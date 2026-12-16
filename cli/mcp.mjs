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
import { assembleSpec, buildKit } from './kit.mjs';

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
}];

function slug(host) { return String(host || 'page').replace(/^www\./, '').replace(/[^a-z0-9]+/gi, '-').replace(/^-+|-+$/g, '').toLowerCase().slice(0, 40) || 'page'; }
function today() { const d = new Date(); return `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, '0')}-${String(d.getDate()).padStart(2, '0')}`; }

// ——— the one tool ———
async function runScan(args) {
  const url = args && args.url;
  if (!url || typeof url !== 'string') throw new Error('`url` is required.');
  if (!/^https?:\/\//i.test(url) && !/^file:\/\//i.test(url)) throw new Error('`url` must start with http://, https:// or file://');
  const widths = Array.isArray(args.widths) && args.widths.length
    ? args.widths.map(n => parseInt(n, 10)).filter(Boolean)
    : [1440, 1024, 768, 390];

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
        if (name !== 'mochi_scan') { fail(id, -32602, `Unknown tool: ${name}`); return; }
        try {
          const result = await runScan((params && params.arguments) || {});
          reply(id, result);
        } catch (err) {
          // Tool-level failure: report inside the result, not as a protocol error.
          reply(id, { content: [{ type: 'text', text: `Scan failed: ${err.message}` }], isError: true });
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
