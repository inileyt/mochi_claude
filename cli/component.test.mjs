/*
 * Mochi CLI component-code test. Pure — no browser. Feeds a spec with detected
 * components through buildKit and checks components.css / .html / .jsx, reusing
 * the extension's own code.js / jsx.js generators.
 *   node cli/component.test.mjs
 */
import assert from 'node:assert/strict';
import { createRequire } from 'node:module';
import { buildKit } from './kit.mjs';

const require = createRequire(import.meta.url);
const zip = require('../src/deep-scan/zip.js');

const tokens = {
  customProperties: { '--brand': '#5b4cf0' },
  colors: { roles: [{ role: 'accent', hex: '#5b4cf0' }, { role: 'text', hex: '#111111' }], backgrounds: ['#ffffff'], text: ['#111111'], border: ['#e6e6ef'] },
  typography: { families: ['Inter'], scale: [{ size: '16px', lineHeight: '24px', weight: '400' }] },
  spacing: { base: 8, scale: [8, 16, 24] }, radius: ['12px'], shadows: [],
};
const components = [
  { id: 'c0', type: 'button', variant: 'primary', size: { name: 'medium' }, text: 'Buy', count: 3,
    styles: { 'background-color': 'rgb(91, 76, 240)', color: 'rgb(255, 255, 255)', 'border-radius': '12px', padding: '8px 16px' },
    tokens: { 'background-color': 'var(--color-accent)', 'border-radius': 'var(--radius-1)' } },
  { id: 'c1', type: 'button', variant: 'secondary', size: { name: 'small' }, text: 'More', count: 1,
    styles: { color: 'rgb(91, 76, 240)', border: '1px solid rgb(91, 76, 240)' }, tokens: {} },
  { id: 'c2', type: 'input', text: 'Email', count: 2, styles: { border: '1px solid rgb(230, 230, 239)', 'border-radius': '8px' }, tokens: {} },
  { id: 'c3', type: 'repeated', name: 'card', count: 4, styles: { border: '1px solid rgb(230, 230, 239)', 'border-radius': '12px', padding: '24px' }, tokens: {} },
];
const spec = {
  tool: 'mochi-cli', title: 'T',
  source: { url: 'https://x.test/', host: 'x.test', viewport: { width: 1440, height: 900 }, ownSite: false, scannedAt: new Date().toISOString(), ms: 1 },
  designSystem: { primary: null, detected: [], note: 'custom' },
  tokens,
  a11y: { lang: 'en', headings: { h1Count: 1, outline: [] }, images: { total: 0, missingAlt: 0 }, controls: { total: 4, unnamed: 0 }, landmarks: { main: true, nav: 1 }, contrast: { checked: 20, failAA: 0, worst: null } },
  components, screenshots: [],
};

const { bytes } = buildKit(spec, []);
const entries = zip.read(bytes);
const names = entries.map(e => e.name);
for (const must of ['components.css', 'components.html', 'components.jsx']) assert.ok(names.includes(must), `missing ${must} (have: ${names.join(', ')})`);
const text = n => Buffer.from(entries.find(e => e.name === n).data).toString('utf8');

const css = text('components.css');
assert.match(css, /\.btn-primary \{/, 'primary button class');
assert.match(css, /background-color: var\(--color-accent\);/, 'measured colour mapped to the token');
assert.match(css, /border-radius: var\(--radius-1\);/, 'radius mapped to the token');
assert.match(css, /\.btn-secondary-small \{/, 'secondary small variant class');
assert.match(css, /\.field \{/, 'input → .field');
assert.match(css, /\.card \{/, 'repeated → .card');

const jsx = text('components.jsx');
assert.match(jsx, /export function Button\(/, 'one <Button variant size>');
assert.match(jsx, /export function Field\(/, 'a <Field>');
assert.match(jsx, /export function Card\(/, 'the card as its own component');
assert.match(jsx, /export default function Preview\(/, 'a <Preview> that renders them');

assert.match(text('components.html'), /<title>Components/, 'preview page');
assert.match(text('components.html'), /btn-primary/, 'preview shows the button');

console.log('ok   mochi components: buildKit emits components.css/.html/.jsx with token-wired classes');
