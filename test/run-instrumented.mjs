// L3 proof: applies each reference patch to a copy of its sample, runs the agent against the fake model and
// a loopback stand-in for Mibo's trace intake, and asserts a trace arrives with the expected service name,
// message content and a tool step. Everything stays on loopback apart from package installs through uv and npm.
// A loopback proxy that refuses every request is set as the proxy of each agent process. It records any attempt to
// reach another host, and a run fails when it saw one. The Collector route runs a Collector container on the host
// network with loopback ports only.
// Usage: node test/run-instrumented.mjs [sample ...]
import { execFile } from 'node:child_process';
import { chmodSync, cpSync, existsSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from 'node:fs';
import { createServer } from 'node:http';
import { connect, createServer as createNetServer } from 'node:net';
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

const COLLECTOR_IMAGE = 'otel/opentelemetry-collector:0.165.0';
const PY = { install: ['uv', 'sync', '-q'], run: ['uv', 'run', '--no-sync', 'python', 'main.py'] };
const NODE = { install: ['npm', 'install', '--silent', '--no-audit', '--no-fund'], run: ['node', 'main.mjs'] };

// `env` is the content-capture setting the reference prescribes. Each value must appear in the reference text.
// The patches name the service in code and read the endpoint and key from MIBO_OTLP_TRACES_ENDPOINT and MIBO_API_KEY.
// `hiddenWith` lists env overrides that must leave the trace without content. A null value removes the variable.
const samples = [
  { name: 'openai-python', service: 'openai-python-agent', reference: 'openai-python.md', ...PY,
    env: { OTEL_SEMCONV_STABILITY_OPT_IN: 'gen_ai_latest_experimental', OTEL_INSTRUMENTATION_GENAI_CAPTURE_MESSAGE_CONTENT: 'span_only' },
    hiddenWith: [{ OTEL_INSTRUMENTATION_GENAI_CAPTURE_MESSAGE_CONTENT: null }] },
  { name: 'langgraph-python', service: 'langgraph-agent', reference: 'langgraph.md', ...PY, env: {} },
  { name: 'vercel-ai-node', service: 'vercel-ai-agent', reference: 'vercel-ai-sdk.md', ...NODE, env: {} },
  { name: 'openai-node', service: 'openai-node-agent', reference: 'openai-node.md', ...NODE, env: {} },
  { name: 'json-api', service: 'json-api-agent', reference: 'json-api.md', run: NODE.run, env: {}, custom: true },
  { name: 'openinference-python', service: 'openinference-agent', reference: 'openinference.md', ...PY, env: {},
    hiddenWith: [{ OPENINFERENCE_HIDE_INPUTS: 'true', OPENINFERENCE_HIDE_OUTPUTS: 'true' }] },
  { name: 'openllmetry-python', service: 'openllmetry-agent', reference: 'openllmetry.md', ...PY,
    env: { TRACELOOP_TRACE_CONTENT: 'true', TRACELOOP_TELEMETRY: 'false' },
    hiddenWith: [{ TRACELOOP_TRACE_CONTENT: 'false' }] },
  { name: 'langsmith-python', service: 'langsmith-agent', reference: 'langsmith-otel.md', ...PY,
    // No hiddenWith: with LANGSMITH_HIDE_* on, LangSmith still exports `{}` as the prompt and completion, which Mibo's
    // content rule counts as text. The hidden-trace claim is therefore not proven for this route.
    // LangSmith sends the reply as LangChain JSON in gen_ai.completion. Mibo's LangSmith normalizer turns it into a message,
    // and this stand-in does not run that normalizer, so the reply is not asserted for this route.
    env: { LANGSMITH_TRACING: 'true', LANGSMITH_TRACING_MODE: 'otel' }, skipReply: true },
  // The Collector route reuses the OpenAI Python sample and its patch. The agent exports to a Collector built from the
  // reference's YAML, and the Collector fans out to a Mibo stand-in and to a second backend.
  { name: 'collector', sample: 'openai-python', patch: 'openai-python', service: 'openai-python-agent', reference: 'collector.md', ...PY,
    env: { OTEL_SEMCONV_STABILITY_OPT_IN: 'gen_ai_latest_experimental', OTEL_INSTRUMENTATION_GENAI_CAPTURE_MESSAGE_CONTENT: 'span_only' },
    collector: true },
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
    for (const m of line.matchAll(/"([A-Za-z0-9._\[\]-]+==[^"]+)"/g)) specs.add(m[1]);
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

// Refuses every proxied request and CONNECT, and remembers the target host.
async function startRefusingProxy() {
  const hits = [];
  const server = createServer((req, res) => {
    hits.push(req.url);
    res.writeHead(403).end();
  });
  server.on('connect', (req, socket) => {
    hits.push(req.url);
    socket.end('HTTP/1.1 403 Forbidden\r\n\r\n');
  });
  await new Promise((r) => server.listen(0, '127.0.0.1', r));
  return { hits, url: `http://127.0.0.1:${server.address().port}`, close: () => new Promise((r) => { server.closeAllConnections?.(); server.close(r); }) };
}

async function freePort() {
  const srv = createNetServer();
  await new Promise((r) => srv.listen(0, '127.0.0.1', r));
  const { port } = srv.address();
  await new Promise((r) => srv.close(r));
  return port;
}

const waitFor = async (test, ms) => {
  for (let t = 0; t < ms; t += 200) {
    if (test()) return true;
    await new Promise((r) => setTimeout(r, 200));
  }
  return test();
};

const portOpen = (port) => new Promise((resolve) => {
  const c = connect(port, '127.0.0.1');
  c.on('connect', () => { c.destroy(); resolve(true); });
  c.on('error', () => resolve(false));
});

function agentEnv(s, model, proxy, endpoint, extra) {
  const env = {
    ...process.env,
    OPENAI_BASE_URL: `http://127.0.0.1:${model.port}/v1`,
    OPENAI_API_KEY: 'dummy-key',
    MIBO_OTLP_TRACES_ENDPOINT: endpoint,
    MIBO_TRACES_URL: endpoint,
    MIBO_API_KEY: API_KEY,
    HTTP_PROXY: proxy.url,
    HTTPS_PROXY: proxy.url,
    ALL_PROXY: proxy.url,
    http_proxy: proxy.url,
    https_proxy: proxy.url,
    NO_PROXY: '127.0.0.1,localhost',
    no_proxy: '127.0.0.1,localhost',
  };
  return withOverrides(env, extra);
}

function withOverrides(base, overrides) {
  const out = { ...base };
  for (const [k, v] of Object.entries(overrides)) {
    if (v === null) delete out[k];
    else out[k] = v;
  }
  return out;
}

async function runOnce(s, dir, { model, proxy, extra }) {
  const otlp = await startFakeOtlp({ apiKey: API_KEY });
  model.requests.length = 0;
  const r = await sh(s.run, dir, agentEnv(s, model, proxy, `${otlp.origin}/public/traces`, extra), 90000);
  await otlp.close();
  return { r, otlp };
}

// The YAML block in the Collector reference is the config under test. Only addresses are substituted.
function collectorConfig(ref, { grpcPort, httpPort, otherOrigin, miboOrigin }) {
  const block = /```yaml\n([\s\S]*?)```/.exec(ref)?.[1];
  if (!block) return null;
  return block
    .replace('0.0.0.0:4317', `127.0.0.1:${grpcPort}`)
    .replace('0.0.0.0:4318', `127.0.0.1:${httpPort}`)
    .replace('<YOUR_EXISTING_BACKEND_ENDPOINT>', otherOrigin)
    .replace('https://api.mibo-ai.com/public/traces', `${miboOrigin}/public/traces`);
}

async function runViaCollector(s, dir, ref, { model, proxy, extra }) {
  const mibo = await startFakeOtlp({ apiKey: API_KEY });
  const other = await startFakeOtlp();
  const [grpcPort, httpPort] = [await freePort(), await freePort()];
  const yaml = collectorConfig(ref, { grpcPort, httpPort, otherOrigin: other.origin, miboOrigin: mibo.origin });
  const cfgDir = mkdtempSync(join(tmpdir(), 'mibo-l3-collector-cfg-'));
  chmodSync(cfgDir, 0o755);
  const cfg = join(cfgDir, 'config.yaml');
  writeFileSync(cfg, yaml ?? '', { mode: 0o644 });
  const name = `mibo-skills-l3-collector-${process.pid}-${grpcPort}`;
  const problems = [];
  let exitInfo = '';
  try {
    if (!yaml) throw new Error('collector reference has no yaml block');
    const up = await sh(['docker', 'run', '-d', '--rm', '--name', name, '--network', 'host', '-e', 'MIBO_API_KEY',
      '-v', `${cfg}:/etc/otelcol/config.yaml:ro`, COLLECTOR_IMAGE, '--config=/etc/otelcol/config.yaml'], dir, { ...process.env, MIBO_API_KEY: API_KEY }, 120000);
    if (up.status !== 0) throw new Error(`docker run failed: ${up.stderr}`);
    let listening = false;
    for (let i = 0; i < 100 && !listening; i++) {
      listening = await portOpen(httpPort);
      if (!listening) await new Promise((r) => setTimeout(r, 200));
    }
    if (!listening) {
      exitInfo = (await sh(['docker', 'logs', name], dir, process.env, 20000)).stderr.slice(-800);
      throw new Error(`collector did not listen on ${httpPort}: ${exitInfo}`);
    }
    model.requests.length = 0;
    const r = await sh(s.run, dir, agentEnv(s, model, proxy, `http://127.0.0.1:${httpPort}/v1/traces`, extra), 90000);
    const both = () => mibo.exports.length > 0 && other.exports.length > 0;
    await waitFor(both, 20000);
    return { r, mibo, other, problems };
  } catch (e) {
    problems.push(e.message);
    return { r: { status: 1, stdout: '', stderr: '' }, mibo, other, problems };
  } finally {
    await sh(['docker', 'rm', '-f', name], dir, process.env, 30000);
    rmSync(cfgDir, { recursive: true, force: true });
    await mibo.close();
    await other.close();
  }
}

const model = await startFakeModel({ quiet: true });
const proxy = await startRefusingProxy();
const only = process.argv.slice(2);
let failed = 0;
const facts = { tool: TOOL, input: INPUT, output: OUTPUT };

function assertTrace(problems, label, exports, service, requests, encoding, { skipReply = false } = {}) {
  const sum = summarize(exports, facts);
  const wrong = requests.filter((q) => q.encoding !== encoding);
  if (wrong.length) problems.push(`${label}: expected ${encoding} exports, got ${[...new Set(wrong.map((q) => q.encoding))].join(', ')}`);
  if (sum.services.length !== 1 || sum.services[0] !== service) problems.push(`${label}: service names ${JSON.stringify(sum.services)}, expected ${service}`);
  if (!sum.hasInput) problems.push(`${label}: no user message at a key Mibo reads`);
  if (!sum.hasOutput && !skipReply) problems.push(`${label}: no final reply at a key Mibo reads`);
  if (!sum.toolStep) problems.push(`${label}: no tool call with a call ID`);
  const roots = new Set(exports.flatMap((e) => e.spans).filter((sp) => !sp.parentSpanId).map((sp) => sp.traceId || 'custom'));
  if (roots.size !== 1) problems.push(`${label}: expected one trace with one root, got ${roots.size} roots`);
}

for (const s of samples.filter((x) => only.length === 0 || only.includes(x.name))) {
  const problems = [];
  const dir = mkdtempSync(join(tmpdir(), `mibo-l3-${s.name}-`));
  proxy.hits.length = 0;
  try {
    cpSync(join(here, 'samples', s.sample ?? s.name), dir, { recursive: true, filter: (p) => !/(node_modules|\.venv)$/.test(p) });
    const patchFile = join(here, 'patches', `${s.patch ?? s.name}.patch`);
    const patch = readFileSync(patchFile, 'utf8');
    const applied = await sh(['git', 'apply', '--whitespace=nowarn', patchFile], dir, process.env, 30000);
    if (applied.status !== 0) problems.push(`patch does not apply: ${applied.stderr}`);

    const refFile = join(refs, s.reference);
    let ref = '';
    if (!existsSync(refFile)) problems.push(`missing reference ${s.reference}`);
    else {
      ref = readFileSync(refFile, 'utf8');
      if (!s.collector) {
        for (const spec of patchedSpecs(patch)) if (!ref.includes(spec)) problems.push(`reference ${s.reference} does not list ${spec}`);
        for (const [k, v] of Object.entries(s.env)) if (!ref.includes(`${k}=${v}`)) problems.push(`reference ${s.reference} does not set ${k}=${v}`);
      }
    }

    if (problems.length === 0 && s.install) {
      const i = await sh(s.install, dir, process.env, 300000);
      if (i.status !== 0) problems.push(`install failed: ${i.stderr}`);
    }
    if (problems.length === 0) {
      const expectOk = (r) => {
        if (r.status !== 0) problems.push(`exit ${r.status}: ${r.stderr.slice(-800)}`);
        if (!r.stdout.includes(OUTPUT)) problems.push(`agent output changed: ${r.stdout}`);
        const calls = model.requests.filter((q) => q.path === '/v1/chat/completions');
        if (!calls.some((q) => !q.hasToolResult) || !calls.some((q) => q.hasToolResult)) problems.push('no tool-call round trip');
      };
      if (s.collector) {
        const c = await runViaCollector(s, dir, ref, { model, proxy, extra: s.env });
        problems.push(...c.problems);
        if (c.problems.length === 0) {
          expectOk(c.r);
          for (const [label, rec] of [['mibo backend', c.mibo], ['other backend', c.other]]) {
            if (rec.exports.length === 0) problems.push(`${label} received nothing through the Collector`);
            else assertTrace(problems, label, rec.exports, s.service, rec.requests, 'protobuf');
          }
          if (!c.mibo.requests.every((q) => q.hasKey)) problems.push('the Collector sent no x-api-key to the Mibo backend');
          if (c.mibo.requests.some((q) => q.status !== 200)) problems.push(`Mibo backend refused an export: ${JSON.stringify(c.mibo.requests)}`);
        }
      } else {
        const { r, otlp } = await runOnce(s, dir, { model, proxy, extra: s.env });
        expectOk(r);
        if (otlp.requests.length === 0) problems.push(`no export reached the receiver. stderr: ${r.stderr.slice(-600)}`);
        if (otlp.requests.some((q) => q.status !== 200)) problems.push(`receiver refused an export: ${JSON.stringify(otlp.requests)}`);
        if (s.custom && otlp.requests.some((q) => q.requestId === undefined)) problems.push('custom export sent no x-request-id');
        assertTrace(problems, 'trace', otlp.exports, s.service, otlp.requests, s.custom ? 'custom-json' : 'protobuf', { skipReply: s.skipReply });

        // The reference claims that the content setting matters. Prove it: the changed run exports spans without content.
        for (const override of s.hiddenWith ?? []) {
          const { otlp: bare } = await runOnce(s, dir, { model, proxy, extra: withOverrides(s.env, override) });
          const bareSum = summarize(bare.exports, facts);
          const label = Object.keys(override).join('+');
          if (bareSum.hasAnyContent) problems.push(`with ${label} changed the trace still carried content`);
          if (bareSum.spanCount === 0) problems.push(`with ${label} changed no spans were exported at all`);
        }
      }
      if (!s.collector) {
        // A missing key must leave the agent working and untraced.
        const { r, otlp } = await runOnce(s, dir, { model, proxy, extra: { ...s.env, MIBO_API_KEY: null } });
        expectOk(r);
        if (otlp.requests.length) problems.push('an export was sent although MIBO_API_KEY was unset');
      }
      if (proxy.hits.length) problems.push(`the agent tried to reach other hosts: ${[...new Set(proxy.hits)].join(', ')}`);
    }
  } finally {
    rmSync(dir, { recursive: true, force: true });
  }
  if (problems.length) { failed++; console.error(`FAIL ${s.name}\n  ${problems.join('\n  ')}`); }
  else console.log(`ok   ${s.name}`);
}

await model.close();
await proxy.close();
process.exit(failed ? 1 : 0);
