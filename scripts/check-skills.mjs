// Repo checks for the skills: frontmatter, name rules, description length, internal links and helper drift.
import { existsSync, readFileSync, readdirSync, statSync } from 'node:fs';
import { dirname, join, resolve } from 'node:path';
import { fileURLToPath } from 'node:url';

const root = join(dirname(fileURLToPath(import.meta.url)), '..');
const ALLOWED_KEYS = new Set(['name', 'description', 'license', 'compatibility', 'metadata', 'allowed-tools']);
const NAME_RE = /^[a-z0-9]+(?:-[a-z0-9]+)*$/;
export const MAX_DESCRIPTION = 1024;
export const MAX_SKILL_LINES = 500;

export function parseFrontmatter(text) {
  const m = /^---\n([\s\S]*?)\n---\n/.exec(text);
  if (!m) return null;
  const fields = {};
  for (const line of m[1].split('\n')) {
    const kv = /^([A-Za-z][\w-]*):\s*(.*)$/.exec(line);
    if (kv) fields[kv[1]] = kv[2].replace(/^(['"])(.*)\1$/, '$2');
  }
  return { fields, body: text.slice(m[0].length) };
}

function markdownFiles(dir) {
  const out = [];
  for (const name of readdirSync(dir)) {
    const p = join(dir, name);
    if (statSync(p).isDirectory()) out.push(...markdownFiles(p));
    else if (name.endsWith('.md')) out.push(p);
  }
  return out;
}

function linkProblems(file, text) {
  const problems = [];
  const stripped = text.replace(/```[\s\S]*?```/g, '').replace(/`[^`\n]*`/g, '');
  for (const m of stripped.matchAll(/\]\(([^)\s]+)\)/g)) {
    const target = m[1];
    if (/^(?:[a-z][a-z0-9+.-]*:|#)/i.test(target)) continue;
    const rel = target.split('#')[0];
    if (rel && !existsSync(resolve(dirname(file), rel))) problems.push(`${file}: broken link ${target}`);
  }
  return problems;
}

// Returns a list of problems for one skill folder. `helper` is the text of shared/mibo.mjs.
export function checkSkill(dir, helper) {
  const problems = [];
  const name = dir.split('/').at(-1);
  const skillFile = join(dir, 'SKILL.md');
  if (!existsSync(skillFile)) return [`${dir}: SKILL.md is missing`];
  const text = readFileSync(skillFile, 'utf8');
  const fm = parseFrontmatter(text);
  if (!fm) return [`${skillFile}: frontmatter is missing`];
  const { fields, body } = fm;
  for (const key of Object.keys(fields)) if (!ALLOWED_KEYS.has(key)) problems.push(`${skillFile}: unknown frontmatter key ${key}`);
  if (!fields.name) problems.push(`${skillFile}: name is missing`);
  else {
    if (fields.name.length > 64 || !NAME_RE.test(fields.name)) problems.push(`${skillFile}: name must be 1-64 lowercase letters, digits and single hyphens`);
    if (fields.name !== name) problems.push(`${skillFile}: name "${fields.name}" must match the folder "${name}"`);
  }
  if (!fields.description) problems.push(`${skillFile}: description is missing`);
  else if (fields.description.length > MAX_DESCRIPTION) problems.push(`${skillFile}: description is ${fields.description.length} characters, the limit is ${MAX_DESCRIPTION}`);
  if (!body.trim()) problems.push(`${skillFile}: body is empty`);
  if (text.split('\n').length > MAX_SKILL_LINES) problems.push(`${skillFile}: longer than ${MAX_SKILL_LINES} lines. Move detail into references/`);
  for (const file of markdownFiles(dir)) problems.push(...linkProblems(file, readFileSync(file, 'utf8')));
  const copy = join(dir, 'scripts', 'mibo.mjs');
  if (!existsSync(copy)) problems.push(`${copy}: missing. Run npm run build`);
  else if (readFileSync(copy, 'utf8') !== helper) problems.push(`${copy}: differs from shared/mibo.mjs. Run npm run build`);
  return problems;
}

export function checkAll(base = root) {
  const helper = readFileSync(join(base, 'shared', 'mibo.mjs'), 'utf8');
  const skillsDir = join(base, 'skills');
  const dirs = readdirSync(skillsDir).map((n) => join(skillsDir, n)).filter((p) => statSync(p).isDirectory());
  return dirs.flatMap((d) => checkSkill(d, helper));
}

if (process.argv[1] === fileURLToPath(import.meta.url)) {
  const problems = checkAll();
  for (const p of problems) console.error(p);
  if (problems.length) {
    console.error(`${problems.length} skill problem(s)`);
    process.exit(1);
  }
  console.log('check-skills: clean');
}
