// Scans tracked and staged files for material that must never enter this public repo.
import { execFileSync } from 'node:child_process';
import { readFileSync } from 'node:fs';
import { fileURLToPath } from 'node:url';

const ALLOWED_REPOS = ['mibo-ai/skills', 'mibo-ai/mibo-docs', 'mibo-ai/mibo-testing-n8n-node'];
const ALLOWED_EMAIL_DOMAINS = ['example.com', 'example.org', 'example.net'];

const isPlaceholder = (s) => /[<>]|x{4,}|X{4,}|0{8,}|\.{3}|…/.test(s);

// Each rule returns the offending strings found in one line.
export const rules = [
  {
    name: 'private-repo-reference',
    find: (line) => {
      const out = [];
      for (const m of line.matchAll(/(?<![@\w])mibo-ai\/([A-Za-z0-9._-]+)/g)) {
        if (!ALLOWED_REPOS.includes(`mibo-ai/${m[1]}`)) out.push(m[0]);
      }
      for (const m of line.matchAll(/\b[A-Za-z0-9_.-]+\/[A-Za-z0-9_.-]+#\d+/g)) {
        if (!ALLOWED_REPOS.includes(m[0].split('#')[0])) out.push(m[0]);
      }
      return out;
    },
  },
  { name: 'absolute-home-path', find: (l) => l.match(/\/home\/[^\s/]+|\/Users\/[^\s/]+|[A-Za-z]:\\+Users/g) ?? [] },
  {
    name: 'email',
    find: (l) =>
      (l.match(/[A-Za-z0-9._%+-]+@[A-Za-z0-9-]+(?:\.[A-Za-z0-9-]+)+/g) ?? []).filter((e) => {
        const [local, domain] = e.toLowerCase().split('@');
        // A package spec such as pkg@1.2.3 has a domain that starts with two numeric labels. No real domain does.
        if (/^\d+\.\d+(?:[.-]|$)/.test(domain)) return false;
        // A tag pin such as skills@v1.0.0 is a version, not a host.
        if (/^v\d+(?:\.\d+)+$/.test(domain)) return false;
        return !ALLOWED_EMAIL_DOMAINS.includes(domain) && !local.includes('noreply') && !local.includes('no-reply');
      }),
  },
  {
    name: 'credential',
    find: (l) => {
      const hits = [
        ...(l.match(/\bmibo_(?:live|setup|test)_[A-Za-z0-9_-]+/g) ?? []),
        ...(l.match(/\bsk-[A-Za-z0-9_-]{8,}/g) ?? []),
        ...(l.match(/\b[A-Fa-f0-9]{32,}\b/g) ?? []),
        ...(l.match(/(?<![A-Za-z0-9+/_-])[A-Za-z0-9+/_-]{32,}={0,2}(?![A-Za-z0-9+/_-])/g) ?? []).filter(
          (t) => /[A-Za-z]/.test(t) && /\d/.test(t) && !/^[A-Za-z0-9_-]*(?:[-_/.][A-Za-z]+){3,}/.test(t),
        ),
      ];
      return hits.filter((h) => !isPlaceholder(h));
    },
  },
  { name: 'internal-host', find: (l) => l.match(/[A-Za-z0-9.-]+\.internal\b/g) ?? [] },
  ...localRules(),
];

// Maintainers keep private patterns in an untracked file, one regular expression per line,
// so the public checker never names them.
function localRules() {
  let text;
  try { text = readFileSync('.leakcheck-local', 'utf8'); } catch { return []; }
  return text
    .split('\n')
    .map((l) => l.trim())
    .filter((l) => l && !l.startsWith('#'))
    .map((pattern) => ({ name: 'local-pattern', find: (l) => l.match(new RegExp(pattern, 'gi')) ?? [] }));
}

export function scanText(text) {
  const findings = [];
  text.split('\n').forEach((line, i) => {
    for (const rule of rules) for (const match of rule.find(line)) findings.push({ rule: rule.name, line: i + 1, match });
  });
  return findings;
}

function listFiles() {
  const out = execFileSync('git', ['ls-files', '--cached', '-z'], { encoding: 'utf8' }); // cached includes staged
  return out.split('\0').filter(Boolean);
}

const LOCKFILES = /(?:^|\/)(?:package-lock\.json|uv\.lock|pnpm-lock\.yaml)$/;

function scanRepo() {
  let bad = 0;
  for (const file of listFiles()) {
    if (LOCKFILES.test(file)) continue; // integrity hashes look like tokens
    let text;
    try { text = readFileSync(file, 'utf8'); } catch { continue; }
    if (text.includes('\0')) continue;
    for (const f of scanText(text)) {
      bad++;
      console.error(`${file}:${f.line} ${f.rule}: ${f.match}`);
    }
  }
  return bad;
}

// Commits must not publish a personal address. Only GitHub noreply addresses pass.
function checkAuthors() {
  let range = 'HEAD';
  try {
    execFileSync('git', ['rev-parse', '--verify', '--quiet', 'origin/main'], { stdio: 'ignore' });
    range = 'origin/main..HEAD';
  } catch {}
  const out = execFileSync('git', ['log', '--format=%h %ae %ce', range], { encoding: 'utf8' });
  let bad = 0;
  for (const line of out.split('\n').filter(Boolean)) {
    const [sha, ...emails] = line.split(' ');
    for (const email of emails) {
      if (!email.endsWith('@users.noreply.github.com')) {
        bad++;
        console.error(`commit ${sha}: author or committer email is not a GitHub noreply address`);
      }
    }
  }
  return bad;
}

if (process.argv[1] === fileURLToPath(import.meta.url)) {
  if (process.argv.includes('--self-test')) {
    const { runSelfTest } = await import('./check-leaks.test.mjs');
    runSelfTest(scanText);
  } else {
    const bad = scanRepo() + checkAuthors();
    if (bad) { console.error(`${bad} leak finding(s)`); process.exit(1); }
    console.log('check-leaks: clean');
  }
}
