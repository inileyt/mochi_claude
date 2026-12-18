#!/usr/bin/env node
/*
 * Mochi MCP server — exposes the CLI's quick scan over the Model Context
 * Protocol (MCP) so an MCP-aware assistant (Claude Desktop, an editor, …) can
 * ask Mochi to scan a page and get a rebuild kit back.
 *
 * Transport: stdio — newline-delimited JSON-RPC 2.0 (the MCP stdio transport).
 * Hand-rolled: no SDK, no new dependency. Playwright stays the only one.
 *
 * Methods: initialize · notifications/initialized · tools/list · tools/call.
 * The one tool is `mochi_scan`. Everything human-readable goes to stderr; stdout
 * carries only JSON-RPC frames, which the transport requires.
 *
 *   mochi-mcp              (started by the MCP client; speaks JSON-RPC on stdio)
 *
 * Read-only: it loads and reads the page; it never clicks, types or submits.
 */
import { writeFile } from 'node:fs/promises';
import { createInterface } from 'node:readline';
import { scanUrl } from './gather.mjs';
import { crawlSite } from './crawl.mjs';
import { assembleSpec, buildKit, buildCrawlKit } from './kit.mjs';

const PROTOCOL_VERSION = '2024-11-05';
const SERVER_INFO = { name: 'mochi', version: '0.1.0' };

const TOOLS = [{
  name: 'mochi_scan',
  description:
    'Scan a public web page in a headless browser and write a rebuild kit (a .zip: ' +
    'PROMPT.md, tokens.css, DESIGN-SYSTEM.md, A11Y.md, spec.json and screenshots at four ' +
    'widths). Measures the page\'s colours, type, spacing and radii, detects the design ' +
    'system (Tailwind, Bootstrap, MUI, shadcn/ui, …) and runs a quick accessibility pass. ' +
    'Read-only: it loads and reads the page; it never clicks, types or submits. This is the ' +
    'quick, scriptable subset of the Mochi browser extension\'s deep scan.',
  inputSchema: {
    type: 'object',
    properties: {
      url: { type: 'string', description: 'The page to scan (http://, https:// or file://).' },
      out: { type: 'string', description: 'Where to write the .zip. Default: rebuild-<host>-<date>.zip in the current directory.' },
      own: { type: 'boolean', description: 'Set when it is your own site, so the kit keeps the original content instead of the placeholder-branding note. Default false.' },
      widths: { type: 'array', items: { type: 'number' }, description: 'Screenshot widths in px. Default [1440, 1024, 768, 390].' },
    },
    required: ['url'],
  },
}, {
  name: 'mochi_crawl',
  description:
    'Crawl a whole site and write one combined rebuild kit (a .zip: a shared tokens.css and ' +
    'DESIGN-SYSTEM.md, a per-page A11Y.md, pages/<slug>/ screenshots, a site-level PROMPT.md ' +
    'and spec.json). Follows same-origin links on the start page plus the sitemap, respects ' +
    'robots.txt, skips login/cart/checkout/account/admin and file links, and caps the page ' +
    'count. Follows links only: it never clicks, types or submits. Use this instead of ' +
    'mochi_scan when the whole site is wanted, not one page.',
  inputSchema: {
    type: 'object',
    properties: {
      url: { type: 'string', description: 'The start page (http://, https:// or file://). The crawl stays on its site.' },
      out: { type: 'string', description: 'Where to write the .zip. Default: rebuild-site-<host>-<date>.zip in the current directory.' },
      own: { type: 'boolean', description: 'Set when it is your own site, so the kit keeps the original content instead of the placeholder-branding note. Default false.' },
      widths: { type: 'array', items: { type: 'number' }, description: 'Screenshot widths in px. Default [1440] (a crawl is many pages).' },
      cap: { type: 'number', description: 'How many pages to scan. Default 10, hard max 25.' },
      include: { type: 'array', items: { type: 'string' }, description: 'Only follow paths matching these globs (e.g. ["/blog/*"]). * = any run, ? = one char, matched against the URL pathname. The start page is always scanned.' },
      exclude: { type: 'array', items: { type: 'string' }, description: 'Skip paths matching these globs (e.g. ["*/tag/*"]). Applied after include.' },
      concurrency: { type: 'number', description: 'Pages to scan at once. Default 1 (sequential), max 4.' },
    },
    required: ['url'],
  },
}];

function slug(host) { return String(host || 'page').replace(/^www\./, '').replace(/[^a-z0-9]+/gi, '-').replace(/^-+|-+$/g, '').toLowerCase().slice(0, 40) || 'page'; }
function today() { const d = new Date(); return `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, '0')}-${String(d.getDate()).padStart(2, '0')}`; }

const isUrl = u => typeof u === 'string' && (/^https?:\/\//i.test(u) || /^file:\/\//i.test(u));
const widthsOf = (args, dflt) => (Array.isArray(args.widths) && args.widths.length ? args.widths.map(n => parseInt(n, 10)).filter(Boolean) : dflt);

// ——— the tools ———
function kitResult(out, bytes, files, summary) {
  const prompt = files.find(f => f.name === 'PROMPT.md').data;
  const tokens = files.find(f => f.name === 'tokens.css').data;
  return {
    content: [
      { type: 'text', text: summary },
      { type: 'text', text: '\n--- PROMPT.md ---\n\n' + prompt },
      { type: 'text', text: '\n--- tokens.css ---\n\n' + tokens },
    ],
  };
}

async function runScan(args) {
  const url = args && args.url;
  if (!isUrl(url)) throw new Error('`url` is required and must start with http://, https:// or file://');
  const widths = widthsOf(args, [1440, 1024, 768, 390]);

  log(`Scanning ${url} …`);
  const g = await scanUrl(url, { own: !!args.own, widths });
  const spec = assembleSpec(g);
  const { files, bytes } = buildKit(spec, g.screenshots);
  const out = args.out || `rebuild-${slug(g.source.host)}-${today()}.zip`;
  await writeFile(out, bytes);

  const ds = spec.designSystem.primary || 'none detected (custom CSS)';
  const summary =
    `Wrote ${out} (${(bytes.length / 1024).toFixed(0)} KB) from ${url}.\n` +
    `Design system: ${ds}. ${spec.tokens.colors.roles.length} colour roles, ` +
    `${spec.tokens.typography.families.length} font families, ${g.screenshots.length} screenshots. ` +
    `Scanned in ${g.source.ms} ms.\n\n` +
    `The .zip has: ${files.map(f => f.name).join(', ')}.\n` +
    `PROMPT.md is the instruction to rebuild the page; tokens.css has the measured design tokens. Both are inlined below.`;
  return kitResult(out, bytes, files, summary);
}

async function runCrawl(args) {
  const url = args && args.url;
  if (!isUrl(url)) throw new Error('`url` is required and must start with http://, https:// or file://');
  const widths = widthsOf(args, undefined); // crawlSite defaults to [1440]

  log(`Crawling ${url} (following links only) …`);
  const crawl = await crawlSite(url, {
    own: !!args.own, widths, cap: args.cap,
    include: Array.isArray(args.include) ? args.include : undefined,
    exclude: Array.isArray(args.exclude) ? args.exclude : undefined,
    concurrency: args.concurrency,
    onProgress: e => { if (e.phase === 'page') log(`  → ${e.url}`); else if (e.phase === 'skip') log(`  ✗ ${e.url} (${e.error})`); },
  });
  const { files, bytes, site } = buildCrawlKit(crawl);
  const out = args.out || `rebuild-site-${slug(crawl.host)}-${today()}.zip`;
  await writeFile(out, bytes);

  const ds = site.designSystem.primary || 'none detected (custom CSS)';
  const summary =
    `Wrote ${out} (${(bytes.length / 1024).toFixed(0)} KB) from ${url}.\n` +
    `Crawled ${site.pages.length} page(s) of ${crawl.plan.found} found: ${site.pages.map(p => p.url).join(', ')}.\n` +
    `Design system: ${ds}. ${site.tokens.colors.roles.length} site-wide colour roles. Crawled in ${crawl.ms} ms.\n\n` +
    `The .zip has one shared layout, shared tokens.css, a per-page A11Y.md and pages/<slug>/ screenshots.\n` +
    `PROMPT.md (how to rebuild the whole site) and tokens.css are inlined below.`;
  return kitResult(out, bytes, files, summary);
}

// ——— JSON-RPC plumbing (stdio, newline-delimited) ———
function log(msg) { process.stderr.write(`[mochi-mcp] ${msg}\n`); }
function send(msg) { process.stdout.write(JSON.stringify(msg) + '\n'); }
function reply(id, result) { send({ jsonrpc: '2.0', id, result }); }
function fail(id, code, message) { send({ jsonrpc: '2.0', id, error: { code, message } }); }

async function handle(msg) {
  const { id, method, params } = msg;
  // Notifications (no id) get no response.
  if (id === undefined || id === null) {
    if (method === 'notifications/initialized') log('client initialized.');
    return;
  }
  try {
    switch (method) {
      case 'initialize':
        reply(id, { protocolVersion: PROTOCOL_VERSION, capabilities: { tools: {} }, serverInfo: SERVER_INFO });
        return;
      case 'ping':
        reply(id, {});
        return;
      case 'tools/list':
        reply(id, { tools: TOOLS });
        return;
      case 'tools/call': {
        const name = params && params.name;
        const run = name === 'mochi_scan' ? runScan : name === 'mochi_crawl' ? runCrawl : null;
        if (!run) { fail(id, -32602, `Unknown tool: ${name}`); return; }
        try {
          reply(id, await run((params && params.arguments) || {}));
        } catch (err) {
          // Tool-level failure: report inside the result, not as a protocol error.
          reply(id, { content: [{ type: 'text', text: `${name} failed: ${err.message}` }], isError: true });
        }
        return;
      }
      default:
        fail(id, -32601, `Method not found: ${method}`);
    }
  } catch (err) {
    fail(id, -32603, err.message);
  }
}

export function serve(input = process.stdin, output = process.stdout) {
  const rl = createInterface({ input, crlfDelay: Infinity });
  rl.on('line', line => {
    const s = line.trim();
    if (!s) return;
    let msg;
    try { msg = JSON.parse(s); } catch { log(`ignoring non-JSON line: ${s.slice(0, 80)}`); return; }
    handle(msg).catch(err => log(`handler error: ${err.message}`));
  });
  log('ready on stdio.');
  return rl;
}

// Only serve when invoked directly (not when imported by the test).
const invokedDirectly = process.argv[1] && import.meta.url === `file://${process.argv[1]}`;
if (invokedDirectly) serve();
