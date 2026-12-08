// Copies the shared helper into every skill folder, because skills install as separate folders.
import { copyFileSync, mkdirSync, readdirSync, statSync } from 'node:fs';
import { dirname, join } from 'node:path';
import { fileURLToPath } from 'node:url';

const root = join(dirname(fileURLToPath(import.meta.url)), '..');

export function skillDirs() {
  const base = join(root, 'skills');
  return readdirSync(base).filter((n) => statSync(join(base, n)).isDirectory()).map((n) => join(base, n));
}

if (process.argv[1] === fileURLToPath(import.meta.url)) {
  for (const dir of skillDirs()) {
    mkdirSync(join(dir, 'scripts'), { recursive: true });
    copyFileSync(join(root, 'shared', 'mibo.mjs'), join(dir, 'scripts', 'mibo.mjs'));
  }
  console.log('build-skills: helper copied into each skill');
}
