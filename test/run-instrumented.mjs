// L3 proof: applies each reference patch to a copy of its sample, runs the agent against the fake model and
// a loopback stand-in for Mibo's trace intake, and asserts a trace arrives with the expected service name,
// message content and a tool step. Everything stays on loopback apart from package installs through uv and npm.
// Usage: node test/run-instrumented.mjs [sample ...]
import { execFile } from 'node:child_process';
import { cpSync, existsSync, mkdtempSync, readFileSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { dirname, join } from 'node:path';
import { fileURLToPath } from 'node:url';
import { startFakeModel } from './fake-model/server.mjs';
import { startFakeOtlp, summarize } from './fake-otlp/server.mjs';

const here = dirname(fileURLToPath(import.meta.url));
const refs = join(here, '..', 'skills', 'mibo-instrument', 'references');
const API_KEY = 'test-key-not-a-secret';
const INPUT = 'Where is order A-1001?';
const OUTPUT = 'Order A-1001 has shipped.';
const TOOL = 'get_order_status';

const PY = { install: ['uv', 'sync', '-q'], run: ['uv', 'run', '--no-sync', 'python', 'main.py'] };
const NODE = { install: ['npm', 'install', '--silent', '--no-audit', '--no-fund'], run: ['node', 'main.mjs'] };

// `env` is the content-capture setting the reference prescribes. Each value must appear in the reference text.
// The patches name the service in code and read the endpoint and key from MIBO_OTLP_TRACES_ENDPOINT and MIBO_API_KEY.
const samples = [
  { name: 'openai-python', service: 'openai-python-agent', reference: 'openai-python.md', ...PY,
    env: { OTEL_SEMCONV_STABILITY_OPT_IN: 'gen_ai_latest_experimental', OTEL_INSTRUMENTATION_GENAI_CAPTURE_MESSAGE_CONTENT: 'span_only' },
    hiddenWithout: ['OTEL_INSTRUMENTATION_GENAI_CAPTURE_MESSAGE_CONTENT'] },
  { name: 'langgraph-python', service: 'langgraph-agent', reference: 'langgraph.md', ...PY, env: {} },
  { name: 'vercel-ai-node', service: 'vercel-ai-agent', reference: 'vercel-ai-sdk.md', ...NODE, env: {} },
  { name: 'openai-node', service: 'openai-node-agent', reference: 'openai-node.md', ...NODE, env: {} },
  { name: 'json-api', service: 'json-api-agent', reference: 'json-api.md', run: NODE.run, env: {}, custom: true },
];

const sh = (cmd, cwd, env, timeout) =>
  new Promise((resolve) => {
    execFile(cmd[0], cmd.slice(1), { cwd, env, timeout, maxBuffer: 16 * 1024 * 1024 }, (err, stdout, stderr) =>
      resolve({ status: err ? (err.code ?? 1) : 0, stdout, stderr }));
  });

// Dependency specs the patch adds, such as "pkg==1.2" or "pkg": "1.2", must be listed in the reference.
// A spec that the patch also removes was only reformatted, so it does not count.
function specsOf(lines) {
  const specs = new Set();
  for (const line of lines) {
    for (const m of line.matchAll(/"([A-Za-z0-9._-]+==[^"]+)"/g)) specs.add(m[1]);
    for (const m of line.matchAll(/"((?:@[a-z0-9-]+\/)?[a-z0-9._-]+)": "(\d[^"]*)"/g)) specs.add(`${m[1]}@${m[2]}`);
  }
  return specs;
}

function patchedSpecs(patch) {
  const lines = patch.split('\n');
  const added = specsOf(lines.filter((l) => l.startsWith('+') && !l.startsWith('+++')));
  const removed = specsOf(lines.filter((l) => l.startsWith('-') && !l.startsWith('---')));
  return [...added].filter((x) => !removed.has(x));
}

async function runOnce(s, dir, env) {
  const model = env.model;
  const otlp = await startFakeOtlp({ apiKey: API_KEY });
  model.requests.length = 0;
  const runEnv = {
    ...process.env,
    OPENAI_BASE_URL: `http://127.0.0.1:${model.port}/v1`,
    OPENAI_API_KEY: 'dummy-key',
    MIBO_OTLP_TRACES_ENDPOINT: `${otlp.origin}/public/traces`,
    MIBO_TRACES_URL: `${otlp.origin}/public/traces`,
    MIBO_API_KEY: API_KEY,
    ...env.extra,
  };
  const r = await sh(s.run, dir, runEnv, 90000);
  await otlp.close();
  return { r, otlp };
}

const model = await startFakeModel({ quiet: true });
const only = process.argv.slice(2);
let failed = 0;

for (const s of samples.filter((x) => only.length === 0 || only.includes(x.name))) {
  const problems = [];
  const dir = mkdtempSync(join(tmpdir(), `mibo-l3-${s.name}-`));
  try {
    cpSync(join(here, 'samples', s.name), dir, { recursive: true, filter: (p) => !/(node_modules|\.venv)$/.test(p) });
    const patchFile = join(here, 'patches', `${s.name}.patch`);
    const patch = readFileSync(patchFile, 'utf8');
    const applied = await sh(['git', 'apply', '--whitespace=nowarn', patchFile], dir, process.env, 30000);
    if (applied.status !== 0) problems.push(`patch does not apply: ${applied.stderr}`);

    const refFile = join(refs, s.reference);
    if (!existsSync(refFile)) problems.push(`missing reference ${s.reference}`);
    else {
      const ref = readFileSync(refFile, 'utf8');
      for (const spec of patchedSpecs(patch)) if (!ref.includes(spec)) problems.push(`reference ${s.reference} does not list ${spec}`);
      for (const [k, v] of Object.entries(s.env)) if (!ref.includes(`${k}=${v}`)) problems.push(`reference ${s.reference} does not set ${k}=${v}`);
    }

    if (problems.length === 0 && s.install) {
      const i = await sh(s.install, dir, process.env, 300000);
      if (i.status !== 0) problems.push(`install failed: ${i.stderr}`);
    }
    if (problems.length === 0) {
      const { r, otlp } = await runOnce(s, dir, { model, extra: s.env });
      if (r.status !== 0) problems.push(`exit ${r.status}: ${r.stderr.slice(-800)}`);
      if (!r.stdout.includes(OUTPUT)) problems.push(`agent output changed: ${r.stdout}`);
      const calls = model.requests.filter((q) => q.path === '/v1/chat/completions');
      if (!calls.some((q) => !q.hasToolResult) || !calls.some((q) => q.hasToolResult)) problems.push('no tool-call round trip');
      const sum = summarize(otlp.exports, { tool: TOOL, input: INPUT, output: OUTPUT });
      if (otlp.requests.length === 0) problems.push(`no export reached the receiver. stderr: ${r.stderr.slice(-600)}`);
      if (otlp.requests.some((q) => q.status !== 200)) problems.push(`receiver refused an export: ${JSON.stringify(otlp.requests)}`);
      if (otlp.requests.some((q) => q.requestId === undefined) && s.custom) problems.push('custom export sent no x-request-id');
      if (sum.services.length !== 1 || sum.services[0] !== s.service) problems.push(`service names ${JSON.stringify(sum.services)}, expected ${s.service}`);
      if (!sum.hasInput) problems.push('user message missing from the trace');
      if (!sum.hasOutput) problems.push('final reply missing from the trace');
      if (!sum.toolStep) problems.push('no tool step in the trace');
      const roots = new Set(otlp.exports.flatMap((e) => e.spans).filter((sp) => !sp.parentSpanId).map((sp) => sp.traceId || 'custom'));
      if (roots.size !== 1) problems.push(`expected one trace with one root, got ${roots.size} roots`);

      // The reference claims that dropping the content setting hides the trace. Prove it for the sample that has one.
      for (const key of s.hiddenWithout ?? []) {
        const extra = Object.fromEntries(Object.entries(s.env).filter(([k]) => k !== key));
        const { otlp: bare } = await runOnce(s, dir, { model, extra });
        const bareSum = summarize(bare.exports, { tool: TOOL, input: INPUT, output: OUTPUT });
        if (bareSum.hasInput || bareSum.hasOutput) problems.push(`without ${key} the trace still carried content`);
        if (bareSum.spanCount === 0) problems.push(`without ${key} no spans were exported at all`);
      }
    }
  } finally {
    rmSync(dir, { recursive: true, force: true });
  }
  if (problems.length) { failed++; console.error(`FAIL ${s.name}\n  ${problems.join('\n  ')}`); }
  else console.log(`ok   ${s.name}`);
}

await model.close();
process.exit(failed ? 1 : 0);
