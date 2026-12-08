/*
 * Whole-site crawl: the URL/robots logic that decides which pages are safe to
 * open, and the combined zip that the crawl produces — checked end to end by
 * packing it and reading it straight back (no error, every file intact).
 *   node test/crawl.test.js
 */
const assert = require('node:assert/strict');

// Minimal globals so the content-script IIFEs load outside a browser.
global.location = { href: 'https://site.co/', origin: 'https://site.co' };
global.Mochi = { deepScan: {}, ui: {}, store: {}, menu: { addItem() {} }, features: [], debugHooks: {} };
require('../src/deep-scan/zip.js');
require('../src/deep-scan/combine.js');
require('../src/deep-scan/crawl.js');
const C = global.Mochi.deepCrawl;
const O = 'https://site.co';

// ——— normalize: same-origin page URLs, no hash, no trailing slash ———
assert.equal(C.normalize('/about', O), 'https://site.co/about');
assert.equal(C.normalize('/about/', O), 'https://site.co/about', 'trailing slash folded');
assert.equal(C.normalize('/a//b/', O), 'https://site.co/a/b', 'double slashes folded');
assert.equal(C.normalize('https://site.co/x#top', O), 'https://site.co/x', 'hash dropped');
assert.equal(C.normalize('/p?a=1', O), 'https://site.co/p?a=1', 'query kept');
assert.equal(C.normalize('https://other.co/x', O), null, 'cross-origin rejected');
assert.equal(C.normalize('mailto:a@b.co', O), null, 'mailto rejected');
assert.equal(C.normalize('tel:+1', O), null, 'tel rejected');
assert.equal(C.normalize('javascript:void(0)', O), null, 'javascript: rejected');

// ——— looksRisky: never auto-open actions, account areas or files ———
for (const p of ['/logout', '/login', '/sign-in', '/account', '/admin', '/cart', '/checkout', '/billing', '/subscribe', '/users/delete', '/file.pdf', '/img.png', '/feed.xml', '/data.json']) {
  assert.equal(C.looksRisky(O + p), true, `risky: ${p}`);
}
for (const p of ['/', '/about', '/projects', '/work/case-study', '/contact', '/world']) {
  assert.equal(C.looksRisky(O + p), false, `safe: ${p}`);
}
assert.equal(C.looksRisky(O + '/p?action=delete'), true, 'acting query rejected');

// ——— robots.txt: respect Disallow for the "*" group, longest-match wins ———
const r1 = C.parseRobots('User-agent: *\nDisallow: /admin\nDisallow: /tmp\nAllow: /tmp/ok');
assert.equal(C.robotsBlocks(r1, '/admin/users'), true);
assert.equal(C.robotsBlocks(r1, '/about'), false);
assert.equal(C.robotsBlocks(r1, '/tmp/secret'), true);
assert.equal(C.robotsBlocks(r1, '/tmp/ok'), false, 'Allow beats shorter Disallow');
const r2 = C.parseRobots('User-agent: *\nDisallow:'); // empty = allow everything
assert.equal(C.robotsBlocks(r2, '/anything'), false);
const r3 = C.parseRobots('User-agent: EvilBot\nDisallow: /'); // not our group
assert.equal(C.robotsBlocks(r3, '/x'), false, 'only the * group applies');

// ——— the combined zip: build it and read it straight back ———
const mkEntry = (path, specText) => ({
  host: 'site.co', path, url: O + path, title: path,
  spec: { structure: { regions: [{ name: 'Header' }, { name: 'Footer' }] } },
  files: [
    { name: 'tokens.css', data: ':root{--c:#fff}' },
    { name: 'SPEC.md', data: specText },
    { name: 'screenshots/full.png', data: new Uint8Array([1, 2, 3, 4, 5]) },
  ],
});
const entries = [mkEntry('/', 'home spec'), mkEntry('/about', 'about spec'), mkEntry('/contact', 'contact spec')];
const files = global.Mochi.deepScan.combine(entries);
const names = files.map(f => f.name);
assert.ok(names.includes('tokens.css'), 'shared tokens deduped to root');
assert.ok(names.includes('SITE.md') && names.includes('PROMPT.md'), 'site-level docs present');
assert.ok(names.includes('pages/home/SPEC.md'), 'per-page folder');
assert.ok(names.includes('pages/about/SPEC.md') && names.includes('pages/contact/SPEC.md'));
assert.equal(names.filter(n => n === 'tokens.css').length, 1, 'tokens kept once at root');

// Pack → read back: the whole point of "no zip error".
const bytes = global.Mochi.zip.build(files);
const back = global.Mochi.zip.read(bytes);
assert.equal(back.length, files.length, 'every file survives the round trip');
const dec = new TextDecoder();
const aboutSpec = back.find(f => f.name === 'pages/about/SPEC.md');
assert.equal(dec.decode(aboutSpec.data), 'about spec', 'text intact');
const shot = back.find(f => f.name === 'pages/home/screenshots/full.png');
assert.deepEqual([...shot.data], [1, 2, 3, 4, 5], 'binary screenshot intact');

// A single-page project must also combine cleanly (no error on n=1).
const one = global.Mochi.zip.read(global.Mochi.zip.build(global.Mochi.deepScan.combine([mkEntry('/', 'solo')])));
assert.ok(one.some(f => f.name === 'SITE.md'), 'single page still produces a site doc');

console.log(`ok   crawl URL/robots logic + combined zip round-trip (${files.length} files)`);
