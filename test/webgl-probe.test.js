/*
 * WebGL / canvas probe: the pure text-building functions — the ones that turn
 * the facts read off a live <canvas> into a report for a person and a prompt
 * for an AI. The live reads (readCanvas/detectEngine) need a real browser GPU,
 * so they're covered by the smoke run, not here.
 *   node test/webgl-probe.test.js
 */
const assert = require('node:assert/strict');

// Minimal globals so the content-script IIFE loads outside a browser.
global.location = { href: 'https://site.co/scene#x', origin: 'https://site.co' };
global.Mochi = { t: (k, v) => k, ui: {}, menu: { addItem() {} }, toolImpl: {} };
require('../src/tools/webgl-probe.js');
const W = global.Mochi.webglProbe;

// ——— describeCanvas: one canvas's facts, line by line ———
const webgl = {
  sel: '#scene', type: 'webgl2', cssW: 1440, cssH: 900, bufW: 2880, bufH: 1800,
  vendor: 'Google Inc.', renderer: 'ANGLE (Apple M1)', glVersion: 'WebGL 2.0', glsl: 'GLSL ES 3.00',
  attrs: { antialias: true, alpha: false, depth: true, stencil: false, preserveDrawingBuffer: false, powerPreference: 'high-performance' },
  maxTexture: 16384, maxTexUnits: 16, extensions: ['EXT_a', 'OES_b', 'WEBGL_c'],
  shaders: [{ type: 'vertex', src: 'void main(){}' }],
};
const dWebgl = W.describeCanvas(webgl);
assert.match(dWebgl, /#scene — WebGL2, 1440×900 css \(2880×1800 buffer\)/);
assert.match(dWebgl, /GPU: Google Inc\. \/ ANGLE \(Apple M1\)/);
assert.match(dWebgl, /antialias, depth/, 'only the enabled attrs are listed');
assert.doesNotMatch(dWebgl, /alpha/, 'disabled attrs are omitted');
assert.match(dWebgl, /power: high-performance/);
assert.match(dWebgl, /max texture 16384px, 16 texture units/);
assert.match(dWebgl, /3 GL extensions/);
assert.match(dWebgl, /1 shader\(s\) on the bound program/);
assert.match(dWebgl, /no still frame/, 'no preserveDrawingBuffer → points at the screenshots');

const twoD = { sel: 'canvas', type: '2d', cssW: 300, cssH: 150, bufW: 300, bufH: 150, frame: 'data:image/png;base64,AAAA' };
const d2d = W.describeCanvas(twoD);
assert.match(d2d, /2D canvas, 300×150 css/);
assert.match(d2d, /a still frame was captured/);
assert.doesNotMatch(d2d, /no still frame/);

// ——— reportText: whole-page report, engine + canvases + shaders ———
const info = {
  url: 'https://site.co/scene',
  libs: { three: 'r160' },
  canvases: [webgl, twoD],
};
const rep = W.reportText(info);
assert.match(rep, /WebGL \/ canvas probe — https:\/\/site\.co\/scene/);
assert.match(rep, /Engine detected: three r160/);
assert.match(rep, /2 canvases:/, 'plural canvas count');
assert.match(rep, /— Shaders \(GLSL\) —/);
assert.match(rep, /\[vertex\]\nvoid main\(\)\{\}/, 'shader source included');
assert.match(rep, /rendered on the GPU/, 'honest note about no DOM to extract');

// No engine, no canvas — still a clean, honest report (no throw, no "undefined").
const empty = W.reportText({ url: 'https://site.co/', libs: {}, canvases: [] });
assert.match(empty, /Engine: not detected/);
assert.match(empty, /No <canvas> found/);
assert.doesNotMatch(empty, /undefined/);

// Singular canvas wording.
const solo = W.reportText({ url: 'https://site.co/', libs: {}, canvases: [twoD] });
assert.match(solo, /1 canvas:/);
assert.doesNotMatch(solo, /1 canvases/);

// ——— prompt: the report plus a recreate-this instruction for the model ———
const p = W.prompt(info);
assert.ok(p.startsWith(W.reportText(info)), 'prompt builds on the report');
assert.match(p, /recreate a similar look/);

console.log('ok   webgl-probe report/prompt/describeCanvas');
