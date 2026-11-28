import { test } from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync, readdirSync, statSync } from 'node:fs';
import { join, relative } from 'node:path';

const root = new URL('../app/', import.meta.url).pathname;
const walk = (d) => readdirSync(d).flatMap((f) => (statSync(join(d, f)).isDirectory() ? walk(join(d, f)) : [join(d, f)]));

test('Service worker cachet elk app-bestand (offline)', () => {
  const sw = readFileSync(join(root, 'sw.js'), 'utf8');
  const listed = new Set([...sw.matchAll(/'\.\/([^']*)'/g)].map((m) => m[1]));
  const files = walk(root).map((f) => relative(root, f)).filter((f) => f !== 'sw.js' && !f.endsWith('LICENSE'));
  const missing = files.filter((f) => !listed.has(f));
  assert.deepEqual(missing, [], 'ontbreekt in ASSETS van sw.js');
  for (const f of listed) if (f) assert.ok(files.includes(f), `${f} staat in ASSETS maar bestaat niet`);
});
