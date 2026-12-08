// Starts the fake model, installs and runs each sample, and asserts the tool-call round trip.
import { execFile } from 'node:child_process';
import { fileURLToPath } from 'node:url';
import { dirname, join } from 'node:path';
import { startFakeModel } from './fake-model/server.mjs';

const here = dirname(fileURLToPath(import.meta.url));
// Async on purpose: the fake model runs in this process and must keep serving while a sample runs.
const sh = (cmd, cwd, env, timeout) =>
  new Promise((resolve) => {
    execFile(cmd[0], cmd.slice(1), { cwd, env, timeout }, (err, stdout, stderr) =>
      resolve({ status: err ? (err.code ?? 1) : 0, stdout, stderr }));
  });

const expected = 'Order A-1001 has shipped.';

const samples = [
  { name: 'openai-python', install: ['uv', 'sync', '--frozen', '-q'], run: ['uv', 'run', '--frozen', 'python', 'main.py'] },
  { name: 'langgraph-python', install: ['uv', 'sync', '--frozen', '-q'], run: ['uv', 'run', '--frozen', 'python', 'main.py'] },
  { name: 'vercel-ai-node', install: ['npm', 'ci', '--silent'], run: ['node', 'main.mjs'] },
  { name: 'openai-node', install: ['npm', 'ci', '--silent'], run: ['node', 'main.mjs'] },
  { name: 'json-api', run: ['node', 'main.mjs'] },
];

const model = await startFakeModel({ quiet: true });
const env = {
  ...process.env,
  OPENAI_BASE_URL: `http://127.0.0.1:${model.port}/v1`,
  OPENAI_API_KEY: 'dummy-key',
};
let failed = 0;

for (const s of samples) {
  const cwd = join(here, 'samples', s.name);
  const problems = [];
  if (s.install) {
    const i = await sh(s.install, cwd, env, 300000);
    if (i.status !== 0) problems.push(`install failed: ${i.stderr}`);
  }
  if (problems.length === 0) {
    model.requests.length = 0;
    const r = await sh(s.run, cwd, env, 60000);
    if (r.status !== 0) problems.push(`exit ${r.status}: ${r.stderr}`);
    if (!r.stdout.includes(expected)) problems.push(`stdout missing "${expected}": ${r.stdout}`);
    const calls = model.requests.filter((q) => q.path === '/v1/chat/completions');
    if (!calls.some((q) => !q.hasToolResult) || !calls.some((q) => q.hasToolResult)) {
      problems.push('fake model did not see a tool-call round trip');
    }
  }
  if (problems.length) { failed++; console.error(`FAIL ${s.name}\n  ${problems.join('\n  ')}`); }
  else console.log(`ok   ${s.name}`);
}

await model.close();
process.exit(failed ? 1 : 0);
