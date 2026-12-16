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
import { shapeTokens, detectDesignSystem, buildKit } from './kit.mjs';

function parseArgs(argv) {
  const a = { widths: [1440, 1024, 768, 390], own: false, headful: false };
  const rest = [];
  for (let i = 0; i < argv.length; i++) {
    const v = argv[i];
    if (v === '-o' || v === '--out') a.out = argv[++i];
    else if (v === '--own') a.own = true;
    else if (v === '--headful') a.headful = true;
    else if (v === '--widths') a.widths = argv[++i].split(',').map(n => parseInt(n, 10)).filter(Boolean);
    else if (v === '--timeout') a.timeout = parseInt(argv[++i], 10) * 1000;
    else rest.push(v);
  }
  a.command = rest[0];
  a.url = rest[1];
  return a;
}

const USAGE = `Mochi CLI — rebuild kit from a URL, headless.

Usage:
  mochi scan <url> [options]

Options:
  -o, --out <file>     where to write the .zip (default: rebuild-<host>-<date>.zip)
  --own                your own site — don't add the placeholder-branding note
  --widths <list>      screenshot widths, comma-separated (default: 1440,1024,768,390)
  --timeout <seconds>  page load timeout (default: 45)
  --headful            show the browser (default: headless)

Writes a .zip: PROMPT.md, tokens.css, DESIGN-SYSTEM.md, A11Y.md, spec.json, screenshots/.
Read-only: it loads and reads the page; it never clicks, types or submits.`;

function slug(host) { return String(host || 'page').replace(/^www\./, '').replace(/[^a-z0-9]+/gi, '-').replace(/^-+|-+$/g, '').toLowerCase().slice(0, 40) || 'page'; }
function today() { const d = new Date(); return `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, '0')}-${String(d.getDate()).padStart(2, '0')}`; }

export async function run(argv) {
  const a = parseArgs(argv);
  if (a.command !== 'scan' || !a.url) { console.log(USAGE); return a.command && a.command !== 'scan' ? 1 : 0; }
  if (!/^https?:\/\//i.test(a.url) && !/^file:\/\//i.test(a.url)) { console.error('Error: <url> must start with http://, https:// or file://'); return 1; }

  console.error(`Scanning ${a.url} …`);
  const g = await scanUrl(a.url, { own: a.own, widths: a.widths, headful: a.headful, timeout: a.timeout });
  const spec = {
    tool: 'mochi-cli', title: g.title, source: g.source,
    designSystem: detectDesignSystem(g.dsSignals),
    tokens: shapeTokens(g.rawTokens),
    a11y: g.a11y,
    screenshots: g.screenshots.map(s => s.name),
  };
  const { bytes } = buildKit(spec, g.screenshots);
  const out = a.out || `rebuild-${slug(g.source.host)}-${today()}.zip`;
  await writeFile(out, bytes);

  const ds = spec.designSystem.primary || 'none (custom CSS)';
  console.error(`✓ ${out} — ${(bytes.length / 1024).toFixed(0)} KB · design system: ${ds} · ${spec.tokens.colors.roles.length} colour roles · ${g.screenshots.length} screenshots · ${g.source.ms} ms`);
  return 0;
}

// Only run when invoked directly (not when imported by the test).
const invokedDirectly = process.argv[1] && import.meta.url === `file://${process.argv[1]}`;
if (invokedDirectly) run(process.argv.slice(2)).then(code => process.exit(code || 0)).catch(err => { console.error('Error:', err.message); process.exit(1); });
