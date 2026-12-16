/*
 * Mochi MCP server test. Spawns the server as a child process, speaks the stdio
 * JSON-RPC handshake (initialize → initialized → tools/list), then calls
 * tools/call with mochi_scan on the repo's own fixture and checks the result.
 *   node cli/mcp.test.mjs
 */
import assert from 'node:assert/strict';
import { spawn } from 'node:child_process';
import { fileURLToPath } from 'node:url';
import { createInterface } from 'node:readline';
import { mkdtemp, readFile, rm } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join } from 'node:path';

const SERVER = fileURLToPath(new URL('./mcp.mjs', import.meta.url));
const FIXTURE = new URL('../test/deep-scan/landing.html', import.meta.url).href;

const tmp = await mkdtemp(join(tmpdir(), 'mochi-mcp-'));
const outZip = join(tmp, 'kit.zip');

const child = spawn(process.execPath, [SERVER], { stdio: ['pipe', 'pipe', 'inherit'] });
const rl = createInterface({ input: child.stdout, crlfDelay: Infinity });

const pending = new Map();
rl.on('line', line => {
  const s = line.trim();
  if (!s) return;
  let msg;
  try { msg = JSON.parse(s); } catch { return; }
  if (msg.id !== undefined && pending.has(msg.id)) { pending.get(msg.id)(msg); pending.delete(msg.id); }
});

function request(id, method, params) {
  return new Promise((resolve, reject) => {
    const t = setTimeout(() => reject(new Error(`timed out waiting for response to ${method}`)), 90000);
    pending.set(id, msg => { clearTimeout(t); resolve(msg); });
    child.stdin.write(JSON.stringify({ jsonrpc: '2.0', id, method, params }) + '\n');
  });
}
function notify(method, params) { child.stdin.write(JSON.stringify({ jsonrpc: '2.0', method, params }) + '\n'); }

try {
  // initialize
  const init = await request(1, 'initialize', { protocolVersion: '2024-11-05', capabilities: {}, clientInfo: { name: 'test', version: '0' } });
  assert.ok(init.result, 'initialize returns a result');
  assert.equal(init.result.serverInfo.name, 'mochi');
  assert.ok(init.result.capabilities.tools, 'advertises tools capability');
  notify('notifications/initialized', {});

  // tools/list
  const list = await request(2, 'tools/list', {});
  assert.ok(Array.isArray(list.result.tools), 'tools/list returns an array');
  const tool = list.result.tools.find(t => t.name === 'mochi_scan');
  assert.ok(tool, 'mochi_scan is listed');
  assert.deepEqual(tool.inputSchema.required, ['url']);

  // unknown method → JSON-RPC error
  const bad = await request(3, 'no/such/method', {});
  assert.ok(bad.error && bad.error.code === -32601, 'unknown method is a -32601 error');

  // tools/call mochi_scan on the fixture
  const call = await request(4, 'tools/call', { name: 'mochi_scan', arguments: { url: FIXTURE, out: outZip, widths: [1440, 768] } });
  assert.ok(call.result, 'tools/call returns a result');
  assert.ok(!call.result.isError, 'scan did not error: ' + JSON.stringify(call.result.content));
  const joined = call.result.content.map(c => c.text).join('\n');
  assert.match(joined, /Wrote .*kit\.zip/, 'summary names the written file');
  assert.match(joined, /PROMPT\.md/, 'summary / inline mentions PROMPT.md');
  assert.match(joined, /Rebuild this page/, 'PROMPT.md is inlined');
  assert.match(joined, /:root \{/, 'tokens.css is inlined');

  // the .zip really landed on disk and is a valid zip
  const bytes = await readFile(outZip);
  assert.ok(bytes.length > 1000, 'kit.zip was written and is non-trivial');
  assert.ok(bytes.slice(0, 2).equals(Buffer.from([0x50, 0x4b])), 'file starts with the PK zip magic');

  // bad url → tool-level error (isError), not a crash
  const err = await request(5, 'tools/call', { name: 'mochi_scan', arguments: { url: 'ftp://nope' } });
  assert.ok(err.result && err.result.isError, 'bad url is reported as a tool error');

  console.log('ok   mochi mcp: handshake + tools/list + tools/call scans the fixture → valid kit zip on disk');
} finally {
  child.stdin.end();
  child.kill();
  await rm(tmp, { recursive: true, force: true });
}
