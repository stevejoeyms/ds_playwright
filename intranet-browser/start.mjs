// Fixed Windows stdio entry for a new isolated Microsoft Edge context.
import { fileURLToPath } from 'node:url';

if (process.platform !== 'win32' || process.arch !== 'x64' || process.argv.length !== 2) {
  console.error('Usage: bundled Windows x64 node.exe start.mjs (no arguments)');
  process.exit(2);
}
// Prevent inherited Playwright config, extension token, or debugger options
// from changing the selected transport, launch mode, or browser profile.
for (const key of Object.keys(process.env)) {
  if (/^(PLAYWRIGHT_|PWDEBUG$|PW_TEST_|PW_MCP_)/i.test(key)) delete process.env[key];
}
const entry = new URL('./vendor/node_modules/@playwright/mcp/cli.js', import.meta.url);
process.argv = [process.execPath, fileURLToPath(entry), '--browser', 'msedge', '--isolated', '--sandbox', '--image-responses', 'omit'];
await import(entry.href);
