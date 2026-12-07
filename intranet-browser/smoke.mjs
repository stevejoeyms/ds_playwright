import assert from 'node:assert/strict';
import { spawn } from 'node:child_process';
import { createInterface } from 'node:readline';
import { fileURLToPath } from 'node:url';
const start = fileURLToPath(new URL('./start.mjs', import.meta.url));
const child = spawn(process.execPath, [start], { stdio: ['pipe', 'pipe', 'inherit'], windowsHide: true });
const exit = new Promise(resolve => child.once('close', resolve));
const pending = new Map();
let serial = 0;
function call(method, params) {
  const id = ++serial;
  return new Promise((resolve, reject) => {
    const timeout = setTimeout(() => { pending.delete(id); reject(new Error(method + ' timed out')); }, 30000);
    pending.set(id, msg => {
      clearTimeout(timeout);
      if (msg.error) reject(new Error(JSON.stringify(msg.error))); else resolve(msg.result);
    });
    send(method, params, id);
  });
}
function send(method, params, id) { child.stdin.write(JSON.stringify({jsonrpc:'2.0', method, params, id}) + '\n'); }
child.stdin.on('error', () => {});
child.on('error', error => console.error(error));
const lines = createInterface({input: child.stdout});
lines.on('line', line => {
  if (!line.trim()) return;
  let message;
  try {
    message = JSON.parse(line);
  } catch (error) {
    for (const [id, done] of pending) {
      pending.delete(id);
      done({ error: { message: 'Invalid JSON from MCP stdout: ' + error.message } });
    }
    return;
  }
  const done = pending.get(message.id);
  pending.delete(message.id);
  done?.(message);
});
try {
  const info = await call('initialize', {protocolVersion:'2025-06-18', capabilities:{}, clientInfo:{name:'local-fixture',version:'1.0.0'}});
  assert.equal(info.serverInfo.version, '1.66.0-alpha-2026-11-09'); // MCP reports Playwright engine version
  send('notifications/initialized');
  const {tools} = await call('tools/list', {});
  for (const name of ['browser_navigate','browser_snapshot','browser_close']) assert(tools.some(t => t.name === name));
  console.log('PASS: stdio discovery: Playwright ' + info.serverInfo.version + ', ' + tools.length + ' tools');
  if (process.argv.includes('--discovery-only')) process.exitCode = 0;
  else {
  const url = 'data:text/html,' + encodeURIComponent('<!doctype html><title>Kit Local Fixture</title><h1>Kit Local Fixture</h1>');
  const nav = await call('tools/call', {name:'browser_navigate',arguments:{url}});
  assert(!nav.isError, JSON.stringify(nav));
  const snapshot = await call('tools/call', {name:'browser_snapshot',arguments:{}});
  assert(!snapshot.isError && JSON.stringify(snapshot).includes('Kit Local Fixture'), JSON.stringify(snapshot));
  const closed = await call('tools/call', {name:'browser_close',arguments:{}});
  assert(!closed.isError, JSON.stringify(closed));
  console.log('PASS: isolated Edge local fixture navigate/snapshot/close');
  }
} finally {
  child.stdin.end();
  const deadline = setTimeout(() => child.kill(), 5000);
  await exit;
  clearTimeout(deadline);
}
