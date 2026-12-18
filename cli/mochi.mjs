#!/usr/bin/env node
/*
 * Mochi CLI — `mochi scan <url>` opens the page in a headless browser and writes
 * a rebuild kit (a .zip): PROMPT.md, tokens.css, DESIGN-SYSTEM.md, A11Y.md,
 * spec.json and screenshots at four widths. A command-line companion to the
 * Mochi browser extension's deep scan (this is the quick, scriptable subset).
 *
 *   mochi scan https://example.com
 *   mochi scan https://example.com -o kit.zip --own --widths 1440,768
 *
 * Read-only: it loads and reads the page; it never clicks, types or submits.
 */
import { writeFile } from 'node:fs/promises';
import { scanUrl } from './gather.mjs';
import { crawlSite } from './crawl.mjs';
import { assembleSpec, buildKit, buildCrawlKit, auditFile } from './kit.mjs';
import { scanReport, crawlReport, evaluateGate } from './gate.mjs';
import { diffSpecs, diffText } from './diff.mjs';

function parseArgs(argv) {
  const a = { own: false, headful: false };
  const rest = [];
  for (let i = 0; i < argv.length; i++) {
    const v = argv[i];
    if (v === '-o' || v === '--out') a.out = argv[++i];
    else if (v === '--own') a.own = true;
    else if (v === '--headful') a.headful = true;
    else if (v === '--widths') a.widths = argv[++i].split(',').map(n => parseInt(n, 10)).filter(Boolean);
    else if (v === '--cap' || v === '--max-pages') a.cap = parseInt(argv[++i], 10);
    else if (v === '--concurrency' || v === '-j') a.concurrency = parseInt(argv[++i], 10);
    else if (v === '--include') (a.include ||= []).push(...argv[++i].split(',').map(s => s.trim()).filter(Boolean));
    else if (v === '--exclude') (a.exclude ||= []).push(...argv[++i].split(',').map(s => s.trim()).filter(Boolean));
    else if (v === '--timeout') a.timeout = parseInt(argv[++i], 10) * 1000;
    else if (v === '--json') a.json = true;
    else if (v === '--no-zip' || v === '--no-kit') a.noZip = true;
    else if (v === '--min-grade') a.minGrade = argv[++i];
    else if (v === '--max-contrast-fails') a.maxContrastFails = parseInt(argv[++i], 10);
    else rest.push(v);
  }
  a.command = rest[0];
  a.url = rest[1];
  a.url2 = rest[2]; // diff takes a second url
  return a;
}

const USAGE = `Mochi CLI — rebuild kit from a URL, headless.

Usage:
  mochi scan <url> [options]     one page → a rebuild kit
  mochi crawl <url> [options]    the whole site → one combined rebuild kit
  mochi diff <url-a> <url-b>     compare two pages — what changed (design, grade, components, a11y)

Options:
  -o, --out <file>     where to write the .zip (default: rebuild-<host>-<date>.zip)
  --own                your own site — don't add the placeholder-branding note
  --widths <list>      screenshot widths, comma-separated
                       (scan default: 1440,1024,768,390; crawl default: 1440)
  --cap <n>            crawl: how many pages to scan (default: 10, max: 25)
  --include <globs>    crawl: only follow paths matching these globs (comma-sep, e.g. /blog/*)
  --exclude <globs>    crawl: skip paths matching these globs (comma-sep, e.g. */tag/*)
  -j, --concurrency <n>  crawl: pages to scan at once (default: 1, max: 4)
  --timeout <seconds>  page load timeout (default: 45)
  --headful            show the browser (default: headless)

CI gate (exit 0 ok · 1 error · 2 a threshold not met):
  --json               print a machine-readable report to stdout (pipe-friendly)
  --no-zip             skip writing the .zip (just report / gate)
  --min-grade <A-F>    fail if the audit grade is below this letter
  --max-contrast-fails <n>  fail if more than n WCAG-AA contrast failures

Writes a .zip: PROMPT.md, tokens.css, DESIGN-SYSTEM.md, A11Y.md, spec.json and screenshots.
crawl follows same-origin links only (and the sitemap), respects robots.txt, skips
login/cart/checkout/account and file links, and caps the page count.
Read-only: it loads and reads pages; it never clicks, types or submits.`;

function slug(host) { return String(host || 'page').replace(/^www\./, '').replace(/[^a-z0-9]+/gi, '-').replace(/^-+|-+$/g, '').toLowerCase().slice(0, 40) || 'page'; }
function today() { const d = new Date(); return `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, '0')}-${String(d.getDate()).padStart(2, '0')}`; }
const isUrl = u => /^https?:\/\//i.test(u) || /^file:\/\//i.test(u);

const COMMANDS = ['scan', 'crawl', 'diff'];

export async function run(argv) {
  const a = parseArgs(argv);
  if (!COMMANDS.includes(a.command) || !a.url) { console.log(USAGE); return a.command && !COMMANDS.includes(a.command) ? 1 : 0; }
  if (!isUrl(a.url)) { console.error('Error: <url> must start with http://, https:// or file://'); return 1; }
  if (a.command === 'diff' && (!a.url2 || !isUrl(a.url2))) { console.error('Error: diff needs two urls — mochi diff <url-a> <url-b>'); return 1; }

  if (a.command === 'diff') return runDiff(a);
  if (a.command === 'crawl') return runCrawl(a);
  return runScan(a);
}

// Scan one url and return a spec with its audit filled in (no files written).
async function specOf(url, a) {
  const g = await scanUrl(url, { own: a.own, widths: a.widths || [1440], headful: a.headful, timeout: a.timeout });
  const spec = assembleSpec(g);
  spec.audit = auditFile(spec.tokens, spec.a11y, spec.source.ownSite).audit;
  return spec;
}

async function runDiff(a) {
  console.error(`Comparing ${a.url}  vs  ${a.url2} …`);
  const [specA, specB] = [await specOf(a.url, a), await specOf(a.url2, a)];
  const d = diffSpecs(specA, specB);
  if (a.json) console.log(JSON.stringify(d, null, 2));
  else process.stdout.write(diffText(d));
  return 0;
}

// Print the JSON report (stdout, for pipes) and/or judge the CI gate. Returns
// the process exit code (0 ok, 2 a threshold not met). Shared by scan & crawl.
function reportAndGate(a, report) {
  if (a.json) console.log(JSON.stringify(report, null, 2));
  const gate = evaluateGate(report, { minGrade: a.minGrade, maxContrastFails: a.maxContrastFails });
  if (!gate.ok) { console.error(`✗ gate failed: ${gate.reasons.join('; ')}`); return gate.code; }
  if (a.minGrade || a.maxContrastFails != null) console.error('✓ gate passed');
  return 0;
}

async function runScan(a) {
  console.error(`Scanning ${a.url} …`);
  const g = await scanUrl(a.url, { own: a.own, widths: a.widths || [1440, 1024, 768, 390], headful: a.headful, timeout: a.timeout });
  const spec = assembleSpec(g);
  const { bytes } = buildKit(spec, g.screenshots); // sets spec.audit (pure; cheap even with --no-zip)

  let out = null;
  if (!a.noZip) { out = a.out || `rebuild-${slug(g.source.host)}-${today()}.zip`; await writeFile(out, bytes); }

  const ds = spec.designSystem.primary || 'none (custom CSS)';
  console.error(`✓ ${out ? `${out} — ${(bytes.length / 1024).toFixed(0)} KB · ` : ''}grade ${spec.audit.grade} · design system: ${ds} · ${spec.tokens.colors.roles.length} colour roles · ${g.screenshots.length} screenshots · ${g.source.ms} ms`);
  return reportAndGate(a, scanReport(spec));
}

async function runCrawl(a) {
  console.error(`Crawling ${a.url} (following links only) …`);
  const crawl = await crawlSite(a.url, {
    own: a.own, widths: a.widths, cap: a.cap, headful: a.headful, timeout: a.timeout,
    include: a.include, exclude: a.exclude, concurrency: a.concurrency,
    onProgress: e => { if (e.phase === 'page') console.error(`  → ${e.url}`); else if (e.phase === 'skip') console.error(`  ✗ ${e.url} (${e.error})`); },
  });
  const { bytes, site } = buildCrawlKit(crawl);

  let out = null;
  if (!a.noZip) { out = a.out || `rebuild-site-${slug(crawl.host)}-${today()}.zip`; await writeFile(out, bytes); }

  const ds = site.designSystem.primary || 'none (custom CSS)';
  console.error(`✓ ${out ? `${out} — ${(bytes.length / 1024).toFixed(0)} KB · ` : ''}${site.pages.length} page(s) of ${crawl.plan.found} found · grade ${site.audit.grade} · design system: ${ds} · ${crawl.ms} ms`);
  return reportAndGate(a, crawlReport(site));
}

// Only run when invoked directly (not when imported by the test).
const invokedDirectly = process.argv[1] && import.meta.url === `file://${process.argv[1]}`;
if (invokedDirectly) run(process.argv.slice(2)).then(code => process.exit(code || 0)).catch(err => { console.error('Error:', err.message); process.exit(1); });
