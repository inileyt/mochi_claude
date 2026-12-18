#!/usr/bin/env node
/*
 * Copy the extension's pure deep-scan modules into cli/vendor/ so a global
 * install (`npm install -g .`) carries them — the CLI can't reach ../src once
 * installed outside the repo. Run by the "vendor" npm script, and by
 * prepack/prepare before a pack or install. Idempotent; a no-op (not an error)
 * when the source isn't there, e.g. an install from an already-packed tarball
 * that already contains vendor/.
 */
import { mkdirSync, copyFileSync, writeFileSync, existsSync, statSync } from 'node:fs';
import { fileURLToPath } from 'node:url';
import { dirname, join } from 'node:path';
import { VENDORED } from '../deep-scan.mjs';

const here = dirname(fileURLToPath(import.meta.url));
const srcDir = join(here, '..', '..', 'src', 'deep-scan');
const outDir = join(here, '..', 'vendor');

if (!existsSync(join(srcDir, 'zip.js'))) {
  console.error('[vendor] ../src/deep-scan not found — nothing to copy (already vendored?).');
  process.exit(0);
}

mkdirSync(outDir, { recursive: true });
let n = 0;
for (const name of VENDORED) {
  const from = join(srcDir, name);
  if (!existsSync(from) || statSync(from).size === 0) {
    console.error(`[vendor] missing or empty source: ${name}`);
    process.exit(1);
  }
  copyFileSync(from, join(outDir, name));
  n++;
}
// The deep-scan files are CommonJS (they set module.exports), but cli/package.json
// is "type": "module", which would make require() treat these .js as ESM and skip
// the module.exports line. This marks the vendor dir as CommonJS so require() works.
writeFileSync(join(outDir, 'package.json'), '{\n  "type": "commonjs"\n}\n');
console.error(`[vendor] copied ${n} deep-scan module(s) → cli/vendor/ (+ package.json: commonjs)`);
