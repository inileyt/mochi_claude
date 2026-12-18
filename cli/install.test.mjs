/*
 * Mochi CLI install test — the deep-scan resolver + the vendoring that makes a
 * global install (outside the repo) work. No browser.
 *   node cli/install.test.mjs
 */
import assert from 'node:assert/strict';
import { execFileSync } from 'node:child_process';
import { mkdtempSync, mkdirSync, copyFileSync, writeFileSync, existsSync, rmSync, statSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { fileURLToPath } from 'node:url';
import { dirname, join } from 'node:path';

const here = dirname(fileURLToPath(import.meta.url));
const { VENDORED, deepScanDir } = await import('./deep-scan.mjs');

// In the repo, the resolver uses the live extension source.
assert.ok(deepScanDir.endsWith(join('src', 'deep-scan')), `in-repo resolver points at the source (got ${deepScanDir})`);

// `npm run vendor` copies the modules into cli/vendor/.
execFileSync('node', [join(here, 'scripts', 'vendor.mjs')], { stdio: 'pipe' });
for (const name of VENDORED) {
  const f = join(here, 'vendor', name);
  assert.ok(existsSync(f) && statSync(f).size > 0, `vendored ${name} exists and is non-empty`);
}

// Simulate a global install: deep-scan.mjs + vendor/ with NO ../src alongside,
// under a "type": "module" package (as the installed CLI is). The resolver must
// fall back to vendor/, and — the subtle part — require() must treat the vendored
// .js as CommonJS (via vendor/package.json) so their module.exports survive.
const tmp = mkdtempSync(join(tmpdir(), 'mochi-install-'));
try {
  writeFileSync(join(tmp, 'package.json'), '{ "type": "module" }\n');
  copyFileSync(join(here, 'deep-scan.mjs'), join(tmp, 'deep-scan.mjs'));
  mkdirSync(join(tmp, 'vendor'));
  for (const name of VENDORED) copyFileSync(join(here, 'vendor', name), join(tmp, 'vendor', name));
  copyFileSync(join(here, 'vendor', 'package.json'), join(tmp, 'vendor', 'package.json'));

  const mod = await import(join(tmp, 'deep-scan.mjs'));
  assert.ok(mod.deepScanDir.endsWith('vendor'), `fallback resolver points at vendor/ (got ${mod.deepScanDir})`);
  assert.equal(typeof mod.designSystem.detect, 'function', 'design-system.detect loaded from vendor');
  assert.equal(typeof mod.code.componentsCss, 'function', 'code.componentsCss loaded from vendor');
  assert.equal(typeof mod.jsx.componentsJsx, 'function', 'jsx.componentsJsx loaded from vendor');
  // zip.build round-trips, proving the vendored module actually runs.
  const bytes = mod.zip.build([{ name: 'a.txt', data: 'hi' }]);
  assert.ok(Buffer.from(bytes.slice(0, 2)).equals(Buffer.from([0x50, 0x4b])), 'vendored zip.build() produces a PK zip');
} finally {
  rmSync(tmp, { recursive: true, force: true });
}

console.log('ok   mochi install: vendor copies the deep-scan modules; the resolver falls back to vendor/ for a global install');
