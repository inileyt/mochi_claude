/*
 * Mochi CLI — one place that loads the extension's pure deep-scan modules.
 *
 * In the repo these live in ../src/deep-scan. A global `npm install` can't reach
 * outside the package directory, so a `vendor/` copy ships with the install (the
 * "vendor" npm script makes it, prepack/prepare run it). We prefer the live
 * source when it's there and fall back to the vendored copy, so both
 * `node cli/mochi.mjs` from a checkout and a globally-installed `mochi` work.
 */
import { createRequire } from 'node:module';
import { existsSync } from 'node:fs';
import { fileURLToPath } from 'node:url';
import { dirname, join } from 'node:path';

const require = createRequire(import.meta.url);
const here = dirname(fileURLToPath(import.meta.url));
const fromSource = join(here, '..', 'src', 'deep-scan');
const fromVendor = join(here, 'vendor');

// The extension source when present (a checkout), else the vendored copy (a
// global install). We test on zip.js — if it's there, the rest is too.
export const deepScanDir = existsSync(join(fromSource, 'zip.js')) ? fromSource : fromVendor;

/** Absolute path to a deep-scan file — e.g. for page.addScriptTag({ path }). */
export function deepScanPath(name) { return join(deepScanDir, name); }

// The modules are IIFEs that hang off globalThis.Mochi; seed the stub harness
// before requiring, as the unit tests do. code.js must load before jsx.js.
globalThis.Mochi = globalThis.Mochi || { deepScan: { addPhase() {}, writers: [] } };
export const designSystem = require(deepScanPath('design-system.js'));
export const zip = require(deepScanPath('zip.js'));
export const audit = require(deepScanPath('audit.js'));
export const code = require(deepScanPath('code.js'));
export const jsx = require(deepScanPath('jsx.js'));

// The names vendored for a global install (kept in sync by scripts/vendor.mjs).
export const VENDORED = ['design-system.js', 'zip.js', 'audit.js', 'code.js', 'jsx.js'];
