/*
 * Mochi CLI test. A pure part (colour + token shaping) that always runs, then
 * an end-to-end part that scans the repo's own landing fixture in headless
 * Chromium and checks the produced kit.
 *   node cli/mochi.test.mjs
 */
import assert from 'node:assert/strict';
import { fileURLToPath } from 'node:url';
import { createRequire } from 'node:module';
import { rgbToHex, shapeTokens, detectDesignSystem, assembleSpec, buildKit } from './kit.mjs';
import { scanUrl } from './gather.mjs';

const require = createRequire(import.meta.url);
const zip = require('../src/deep-scan/zip.js');

// ——— pure: colour parsing ———
assert.equal(rgbToHex('rgb(91, 76, 240)'), '#5b4cf0');
assert.equal(rgbToHex('rgba(0, 0, 0, 0)'), null, 'fully transparent is not a colour');
assert.equal(rgbToHex('#ABCDEF'), '#abcdef');
assert.equal(rgbToHex('nonsense'), null);

// ——— pure: token shaping from raw tallies ———
const shaped = shapeTokens({
  varMap: { '--brand': '#5b4cf0' },
  bg: { 'rgb(255, 255, 255)': 9000, 'rgb(91, 76, 240)': 400 },
  text: { 'rgb(17, 17, 17)': 500, 'rgb(91, 76, 240)': 120 },
  border: { 'rgb(230, 230, 239)': 10 },
  fam: { 'system-ui': 900, 'Inter': 200 },
  type: { '16px/24px/400': 800, '40px/48px/700': 60 },
  space: { '8': 5, '16': 4, '24': 3, '13': 1 },
  radius: { '12px': 7 }, shadow: { '0 8px 24px rgba(0,0,0,.1)': 3 },
});
assert.ok(shaped.colors.roles.some(r => r.role === 'text' && r.hex === '#111111'), JSON.stringify(shaped.colors.roles));
assert.ok(shaped.colors.roles.some(r => r.role === 'accent' && r.hex === '#5b4cf0'), 'brand becomes the accent');
assert.equal(shaped.spacing.base, 8, 'base 8 from a mostly-8-multiple scale');
assert.deepEqual(shaped.typography.families, ['system-ui', 'Inter']);
assert.equal(shaped.typography.scale[0].size, '40px', 'scale is largest-first');
assert.equal(shaped.customProperties['--brand'], '#5b4cf0');

// detect() reused from the extension works on empty signals (no throw, no framework)
assert.equal(detectDesignSystem({}).primary, null);

// ——— end to end: scan the repo's own fixture, check the kit ———
const fixture = new URL('../test/deep-scan/landing.html', import.meta.url).href;
const g = await scanUrl(fixture, { widths: [1440, 768] });
const spec = assembleSpec(g);
const { bytes } = buildKit(spec, g.screenshots);

const entries = zip.read(bytes);
const names = entries.map(e => e.name);
for (const must of ['PROMPT.md', 'README.md', 'tokens.css', 'DESIGN-SYSTEM.md', 'AUDIT.md', 'A11Y.md', 'spec.json', 'screenshots/full-1440.png', 'screenshots/full-768.png']) {
  assert.ok(names.includes(must), `kit missing ${must} (have: ${names.join(', ')})`);
}
const text = n => Buffer.from(entries.find(e => e.name === n).data).toString('utf8');
assert.match(text('tokens.css'), /:root \{/);
assert.match(text('tokens.css'), /--color-\w+:/, 'tokens.css has at least one colour role');
assert.match(text('tokens.css'), /--brand: #5b4cf0/, 'the page\'s own brand var is carried through');
assert.match(text('PROMPT.md'), /Rebuild this page/);
assert.match(text('A11Y.md'), /Heading outline/);
const parsed = JSON.parse(text('spec.json'));
assert.equal(parsed.a11y.lang, 'en');
assert.equal(parsed.a11y.headings.h1Count, 1);
assert.equal(parsed.a11y.landmarks.main, true);
assert.ok(parsed.a11y.contrast && Number.isInteger(parsed.a11y.contrast.checked) && parsed.a11y.contrast.checked > 0, 'contrast was measured on real text');
assert.match(text('AUDIT.md'), /fail WCAG AA/, 'AUDIT.md reports the contrast check');
// components detected on the rich fixture → component code in the kit
assert.ok(names.includes('components.css') && names.includes('components.jsx'), 'component code files are in the kit');
assert.ok(parsed.components.length > 0, 'components were detected and carried into spec.json');
assert.match(text('components.css'), /\.btn-primary[\w-]*\s*\{/, 'a primary button class was generated');
assert.match(text('components.jsx'), /export function Button\(/, 'the JSX <Button> was generated');
assert.equal(parsed.source.ownSite, false);
assert.ok(Buffer.from(entries.find(e => e.name === 'screenshots/full-1440.png').data).slice(0, 8).equals(Buffer.from([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a])), 'screenshot is a real PNG');

console.log('ok   mochi cli: colour/token shaping + end-to-end scan of the fixture → valid kit zip');
