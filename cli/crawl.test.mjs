/*
 * Mochi CLI crawl test. A pure part (normalise / risky / robots / plan) that
 * always runs, then an end-to-end crawl of the repo's own 3-page fixture site
 * in headless Chromium, checking the combined kit.
 *   node cli/crawl.test.mjs
 */
import assert from 'node:assert/strict';
import { createRequire } from 'node:module';
import { normalize, looksRisky, parseRobots, robotsBlocks, buildPlan, globToRe } from './crawl.mjs';
import { crawlSite } from './crawl.mjs';
import { buildCrawlKit } from './kit.mjs';

const require = createRequire(import.meta.url);
const zip = require('../src/deep-scan/zip.js');

// ——— pure: normalise + risky filtering ———
assert.equal(normalize('https://x.com/a/', 'https://x.com'), 'https://x.com/a', 'trailing slash dropped');
assert.equal(normalize('https://x.com/a#top', 'https://x.com'), 'https://x.com/a', 'hash dropped');
assert.equal(normalize('https://other.com/a', 'https://x.com'), null, 'cross-origin rejected');
assert.equal(normalize('mailto:a@x.com', 'https://x.com'), null, 'non-http rejected');
assert.ok(looksRisky('https://x.com/login'), 'login is risky');
assert.ok(looksRisky('https://x.com/cart/checkout'), 'checkout is risky');
assert.ok(looksRisky('https://x.com/report.pdf'), 'file link is risky');
assert.ok(!looksRisky('https://x.com/about'), 'a normal page is fine');

// ——— pure: robots ———
const rules = parseRobots('User-agent: *\nDisallow: /private\nAllow: /private/ok\n');
assert.ok(robotsBlocks(rules, '/private/secret'), 'blocked under /private');
assert.ok(!robotsBlocks(rules, '/private/ok'), 'Allow beats Disallow (longer match)');
assert.ok(!robotsBlocks(rules, '/public'), 'unlisted path allowed');

// ——— pure: plan — order, de-risk, dedupe, cap ———
const plan = buildPlan({
  start: 'https://x.com/',
  origin: 'https://x.com',
  links: ['https://x.com/about', 'https://x.com/login', 'https://x.com/about', 'https://other.com/a'],
  sitemap: ['https://x.com/pricing', 'https://x.com/cart'],
  robotsRules: [],
  cap: 10,
});
assert.equal(plan.urls[0], 'https://x.com/', 'start page first');
assert.ok(plan.urls.includes('https://x.com/about') && plan.urls.includes('https://x.com/pricing'));
assert.ok(!plan.urls.some(u => /login|cart/.test(u)), 'risky URLs excluded');
assert.ok(!plan.urls.includes('https://other.com/a'), 'cross-origin excluded');
assert.equal(new Set(plan.urls).size, plan.urls.length, 'no duplicates');
assert.ok(buildPlan({ start: 'https://x.com/', origin: 'https://x.com', links: ['https://x.com/a', 'https://x.com/b', 'https://x.com/c'], cap: 2 }).urls.length === 2, 'cap respected');

// ——— pure: glob → regexp, matched against the pathname ———
assert.ok(globToRe('/blog/*').test('/blog/hello') && !globToRe('/blog/*').test('/about'), '* matches a run');
assert.ok(globToRe('/post/?').test('/post/5') && !globToRe('/post/?').test('/post/55'), '? matches one char');
assert.ok(globToRe('/a.b').test('/a.b') && !globToRe('/a.b').test('/axb'), 'the dot is literal, not any-char');

// ——— pure: plan filters — include keeps, exclude drops, start always kept ———
const inc = buildPlan({
  start: 'https://x.com/', origin: 'https://x.com',
  links: ['https://x.com/blog/a', 'https://x.com/about', 'https://x.com/blog/b'],
  include: ['/blog/*'],
});
assert.ok(inc.urls.includes('https://x.com/'), 'start page kept despite include filter');
assert.ok(inc.urls.includes('https://x.com/blog/a') && inc.urls.includes('https://x.com/blog/b'), 'included paths kept');
assert.ok(!inc.urls.includes('https://x.com/about'), 'paths not matching include are dropped');

const exc = buildPlan({
  start: 'https://x.com/', origin: 'https://x.com',
  links: ['https://x.com/blog/a', 'https://x.com/about'],
  exclude: ['*/about'],
});
assert.ok(exc.urls.includes('https://x.com/blog/a') && !exc.urls.includes('https://x.com/about'), 'excluded path dropped, others kept');

// ——— end to end: crawl the fixture site, check the combined kit ———
const start = new URL('../test/deep-scan/site/index.html', import.meta.url).href;
const crawl = await crawlSite(start, { widths: [1024], cap: 10 });
assert.ok(crawl.pages.length >= 3, `expected ≥3 pages, got ${crawl.pages.length}`);
const scannedUrls = crawl.pages.map(p => p.source.url);
assert.ok(scannedUrls.some(u => u.endsWith('index.html')), 'start page scanned');
assert.ok(scannedUrls.some(u => u.endsWith('about.html')), 'about discovered and scanned');
assert.ok(scannedUrls.some(u => u.endsWith('pricing.html')), 'pricing discovered and scanned');
assert.ok(!scannedUrls.some(u => u.endsWith('login.html')), 'login (risky) was NOT scanned');

const { bytes, site } = buildCrawlKit(crawl);
const entries = zip.read(bytes);
const names = entries.map(e => e.name);
for (const must of ['PROMPT.md', 'README.md', 'tokens.css', 'DESIGN-SYSTEM.md', 'AUDIT.md', 'A11Y.md', 'spec.json']) {
  assert.ok(names.includes(must), `kit missing ${must} (have: ${names.join(', ')})`);
}
// one screenshot folder per page
assert.ok(names.filter(n => n.startsWith('pages/') && n.endsWith('.png')).length >= 3, 'a screenshot per page');
const text = n => Buffer.from(entries.find(e => e.name === n).data).toString('utf8');
assert.match(text('tokens.css'), /--brand: #5b4cf0/, 'site-wide brand var carried through');
assert.match(text('tokens.css'), /--color-\w+: #5b4cf0/, 'the brand colour is captured as a site colour role');
assert.match(text('PROMPT.md'), /whole-site/i, 'prompt is the site prompt');
assert.match(text('PROMPT.md'), /shared layout/i, 'prompt tells it to share a layout');
assert.match(text('A11Y.md'), /per page/i, 'a11y is per page');
// the site-wide component library (the fixture's .btn anchor → a button)
assert.ok(names.includes('components.css') && names.includes('components.jsx'), 'site-wide component code is in the kit');
assert.match(text('components.css'), /\.btn[\w-]*\s*\{/, 'a button class was generated for the site');
const parsed = JSON.parse(text('spec.json'));
assert.equal(parsed.tool, 'mochi-cli-crawl');
assert.ok(Array.isArray(parsed.components) && parsed.components.length > 0, 'site components listed in spec.json');
assert.ok(parsed.pages.every(p => p.slug && p.url), 'every page has a slug and url');
assert.ok(Buffer.from(bytes.slice(0, 2)).equals(Buffer.from([0x50, 0x4b])), 'valid zip (PK magic)');

// ——— end to end: filters + concurrency on the same fixture ———
const crawl2 = await crawlSite(start, { widths: [1024], cap: 10, exclude: ['*/about.html'], concurrency: 2 });
const urls2 = crawl2.pages.map(p => p.source.url);
assert.ok(urls2.some(u => u.endsWith('index.html')), 'start page still scanned with filters + concurrency');
assert.ok(urls2.some(u => u.endsWith('pricing.html')), 'pricing still scanned');
assert.ok(!urls2.some(u => u.endsWith('about.html')), 'excluded about.html was NOT scanned');
assert.ok(!urls2.some(u => u.endsWith('login.html')), 'risky login still not scanned');

console.log(`ok   mochi crawl: planning + filters + end-to-end crawl of the ${crawl.pages.length}-page fixture (and a filtered, concurrent pass) → valid combined kit`);
