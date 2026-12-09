// L1: the repo checks themselves reject each class of broken skill.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { mkdirSync, mkdtempSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { checkSkill } from '../scripts/check-skills.mjs';

const HELPER = '// helper\n';

function skill(t, files) {
  const base = mkdtempSync(join(tmpdir(), 'skills-check-'));
  t.after(() => rmSync(base, { recursive: true, force: true }));
  const dir = join(base, 'demo-skill');
  for (const [rel, text] of Object.entries(files)) {
    const p = join(dir, rel);
    mkdirSync(join(p, '..'), { recursive: true });
    writeFileSync(p, text);
  }
  return dir;
}

const good = { 'SKILL.md': '---\nname: demo-skill\ndescription: Use when the user asks for a demo.\n---\n# Demo\nSee [more](references/more.md).\n', 'references/more.md': '# More\n', 'scripts/mibo.mjs': HELPER };

test('a well-formed skill passes', (t) => assert.deepEqual(checkSkill(skill(t, good), HELPER), []));

for (const [label, files, expected] of [
  ['missing frontmatter', { ...good, 'SKILL.md': '# Demo\n' }, /frontmatter is missing/],
  ['name differs from folder', { ...good, 'SKILL.md': good['SKILL.md'].replace('name: demo-skill', 'name: other') }, /must match the folder/],
  ['uppercase name', { ...good, 'SKILL.md': good['SKILL.md'].replace('name: demo-skill', 'name: Demo--Skill') }, /lowercase letters/],
  ['long description', { ...good, 'SKILL.md': good['SKILL.md'].replace('Use when the user asks for a demo.', 'x'.repeat(1025)) }, /description is 1025/],
  ['missing description', { ...good, 'SKILL.md': '---\nname: demo-skill\n---\nbody\n' }, /description is missing/],
  ['unknown key', { ...good, 'SKILL.md': good['SKILL.md'].replace('---\n#', 'extra: 1\n---\n#') }, /unknown frontmatter key/],
  ['broken link', { ...good, 'SKILL.md': `${good['SKILL.md']}[gone](references/gone.md)\n` }, /broken link references\/gone\.md/],
  ['helper drift', { ...good, 'scripts/mibo.mjs': '// edited\n' }, /differs from shared/],
  ['helper missing', { 'SKILL.md': good['SKILL.md'], 'references/more.md': '# More\n' }, /mibo\.mjs: missing/],
]) {
  test(`check rejects ${label}`, (t) => assert.match(checkSkill(skill(t, files), HELPER).join('\n'), expected));
}

test('links inside code spans and external links are not checked', (t) => {
  const files = { ...good, 'SKILL.md': `${good['SKILL.md']}Run \`[x](nowhere.md)\` or see [site](https://example.com) and [top](#demo).\n` };
  assert.deepEqual(checkSkill(skill(t, files), HELPER), []);
});

test('every patch and reference that reads an endpoint from the environment accepts only https or loopback', async () => {
  const { readdirSync, readFileSync } = await import('node:fs');
  const dirs = [new URL('./patches/', import.meta.url), new URL('../skills/mibo-instrument/references/', import.meta.url)];
  let seen = 0;
  for (const dir of dirs) {
    for (const name of readdirSync(dir)) {
      const text = readFileSync(new URL(name, dir), 'utf8');
      if (!/MIBO_OTLP_TRACES_ENDPOINT|MIBO_TRACES_URL/.test(text) || !/os\.environ\.get\("MIBO_OTLP|process\.env\.MIBO_(OTLP_TRACES_ENDPOINT|TRACES_URL)/.test(text)) continue;
      seen += 1;
      assert.match(text, /127\.0\.0\.1/, `${name} reads an endpoint from the environment without a loopback check`);
      assert.doesNotMatch(text, /endpoint=os\.environ\.get\("MIBO_OTLP_TRACES_ENDPOINT"/, `${name} passes the raw variable to the exporter`);
    }
  }
  assert.ok(seen >= 8);
});
