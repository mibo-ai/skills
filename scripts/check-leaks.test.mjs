// Fixture strings are assembled at runtime so this file passes the scan itself.
import assert from 'node:assert/strict';

const j = (...p) => p.join('');
const fixtures = {
  bad: [
    ['private-repo-reference', j('https://github.com/mibo-', 'ai/', 'secret-service')],
    ['private-repo-reference', j('see mibo-', 'ai/', 'other', '#', '12')],
    ['absolute-home-path', j('/ho', 'me/', 'someone/project')],
    ['absolute-home-path', j('/Us', 'ers/', 'someone')],
    ['absolute-home-path', j('C:', '\\', 'Us', 'ers', '\\x')],
    ['email', j('jane', '@', 'corp.io')],
    ['email', j('alice', '@', 'corp.com-based')],
    ['email', j('alice', '@', 'corp.com1')],
    ['email', j('alice', '@', 'corp.com.2')],
    ['email', j('a', '@', 'b.xn--p1ai')],
    ['email', j('bob', '@', '163.com')],
    ['email', j('bob', '@', '123.com')],
    ['email', j('alice', '@', '360.cn')],
    ['email', j('bob', '@', '10.example.org')],
    ['credential', j('mibo_', 'live_', 'a1B2c3D4e5F6')],
    ['credential', j('mibo_', 'setup_', 'a1B2c3D4e5F6')],
    ['credential', j('s', 'k-', 'proj1234abcd5678')],
    ['credential', 'a1b2c3d4'.repeat(4)],
    ['credential', j('Zm9vYmFy', 'QUJDREVG', 'MTIzNDU2', 'Nzg5MGFi')],
    ['internal-host', j('db.', 'internal')],
  ],
  ok: [
    'https://github.com/mibo-ai/skills',
    'https://github.com/mibo-ai/mibo-docs/issues',
    'npm i @mibo-ai/something and mibo-ai/mibo-testing-n8n-node#3',
    'contact support@example.com or noreply@mibo-ai.dev',
    'npm install --save-exact @ai-sdk/otel@1.0.192 and uv add pkg==1.0',
    j('x', '@', '1.0.0-beta.rc'),
    j('pkg', '@', '1.2.3'),
    j('key = mibo_', 'live_', '<your-api-key>'),
    j('key = mibo_', 'live_', 'xxxxxxxxxxxx'),
    j('key = s', 'k-', 'xxxxxxxxxxxxxxxx'),
    '0'.repeat(40),
    'See https://example.com/docs/getting-started/connect-your-agent-quickly',
  ],
};

export function runSelfTest(scanText) {
  for (const [rule, text] of fixtures.bad) {
    assert.ok(scanText(text).some((f) => f.rule === rule), `expected ${rule} for: ${text}`);
  }
  for (const text of fixtures.ok) {
    assert.deepEqual(scanText(text), [], `expected clean for: ${text}`);
  }
  console.log(`check-leaks self-test: ${fixtures.bad.length + fixtures.ok.length} cases passed`);
}
