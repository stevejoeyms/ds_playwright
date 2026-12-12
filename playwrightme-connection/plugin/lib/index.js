'use strict';
// Host half: register the extension-mode Playwright MCP server at load time.
// One server only. The browser choice is a small non-secret marker in the
// credential store; a marker change remounts the registration live, so the
// Settings card does not require a Harness restart for browser or token edits.
const { existsSync, readFileSync } = require('node:fs');
const { join, dirname, isAbsolute } = require('node:path');

const SERVER = 'playwright_me';
const TOKEN_ENV = 'PLAYWRIGHT_MCP_EXTENSION_TOKEN';
const USE_CHROME_REF = 'PLAYWRIGHTME_USE_CHROME';
const EDGE_TOKEN_REF = 'PLAYWRIGHT_MCP_EXTENSION_TOKEN';
const CHROME_TOKEN_REF = 'PLAYWRIGHT_MCP_EXTENSION_TOKEN_CHROME';
const BROWSERS = {
  msedge: { id: 'msedge', tokenRef: EDGE_TOKEN_REF },
  chrome: { id: 'chrome', tokenRef: CHROME_TOKEN_REF },
};

exports.name = '@local/playwrightme-connection';
exports.inject = ['mcpManager', 'credentials'];

function readRuntime(env) {
  const candidates = [];
  if (env.PLAYWRIGHTME_RUNTIME) candidates.push(env.PLAYWRIGHTME_RUNTIME);
  if (env.DSH_HOME) candidates.push(join(env.DSH_HOME, 'playwrightme.json'));
  candidates.push(join(env.USERPROFILE || '', '.dsh', 'playwrightme.json'));
  for (const file of candidates) {
    if (!file || !existsSync(file)) continue;
    try {
      const data = JSON.parse(readFileSync(file, 'utf8'));
      if (data && typeof data.node === 'string' && typeof data.cli === 'string') {
        const base = dirname(file);
        const node = isAbsolute(data.node) ? data.node : join(base, data.node);
        const cli = isAbsolute(data.cli) ? data.cli : join(base, data.cli);
        if (existsSync(node) && existsSync(cli)) return { ...data, node, cli, descriptor: file };
      }
    } catch { /* try the next candidate */ }
  }
  return undefined;
}

function normalizeBrowser(value) {
  return String(value || '').trim().toLowerCase() === 'chrome' ? 'chrome' : 'msedge';
}

async function readBrowser(ctx) {
  try {
    const credentials = ctx.credentials
      || (typeof ctx.get === 'function' ? ctx.get('credentials') : undefined);
    if (!credentials || typeof credentials.resolve !== 'function') return 'msedge';
    const hit = await credentials.resolve(USE_CHROME_REF);
    return hit && typeof hit.value === 'string' && hit.value.trim() !== '' ? 'chrome' : 'msedge';
  } catch (error) {
    ctx.logger?.warn?.('playwrightme: could not read the browser choice: %s',
      error && error.message ? error.message : String(error));
    return 'msedge';
  }
}

function serverConfig(runtime, browser) {
  const choice = BROWSERS[normalizeBrowser(browser)];
  return {
    transport: 'stdio',
    command: runtime.node,
    args: [runtime.cli, '--extension', '--browser', choice.id],
    // The upstream extension reads one fixed variable. The value still comes
    // from the credential reference that belongs to the selected browser, so
    // Edge and Chrome tokens never overwrite each other.
    env: { [TOKEN_ENV]: '$' + '{credential:' + choice.tokenRef + '}' },
    startupTimeoutMs: 120000,
    toolCallTimeoutMs: 120000,
  };
}

exports.apply = function apply(ctx) {
  const runtime = readRuntime(process.env);
  if (!runtime) {
    ctx.logger?.warn?.('playwrightme: runtime unavailable; configure PLAYWRIGHTME_RUNTIME or install the intranet kit, then restart DSH.');
    return;
  }
  if (typeof ctx.mcpManager?.register !== 'function') {
    ctx.logger?.warn?.('playwrightme: mcp-manager is not mounted; the browser connection stays unregistered.');
    return;
  }

  let disposed = false;
  let currentBrowser;
  let disposeServer;
  let chain = Promise.resolve();

  function warn(message, error) {
    ctx.logger?.warn?.('playwrightme: %s: %s', message,
      error && error.message ? error.message : String(error));
  }

  function mount(browser, force = false) {
    const next = normalizeBrowser(browser);
    if (disposed || (!force && next === currentBrowser)) return;
    if (typeof disposeServer === 'function') {
      try { disposeServer(); } catch (error) { warn('could not unregister the previous server', error); }
      disposeServer = undefined;
    }
    currentBrowser = next;
    try {
      disposeServer = ctx.mcpManager.register(SERVER, serverConfig(runtime, next));
    } catch (error) {
      currentBrowser = undefined;
      warn('could not register the MCP server for ' + next, error);
    }
  }

  function refresh(force = false) {
    chain = chain.then(async () => {
      if (disposed) return;
      const browser = await readBrowser(ctx);
      mount(browser, force);
    }).catch((error) => warn('browser choice refresh failed', error));
    return chain;
  }

  function handleCredentialUpdate(ref) {
    if (ref === USE_CHROME_REF) {
      void refresh(false);
      return;
    }
    if (ref !== EDGE_TOKEN_REF && ref !== CHROME_TOKEN_REF) return;
    chain = chain.then(async () => {
      if (disposed) return;
      const browser = await readBrowser(ctx);
      const expectedRef = BROWSERS[browser].tokenRef;
      if (ref === expectedRef || !currentBrowser) {
        mount(browser, true);
      }
    }).catch((error) => warn('token update refresh failed', error));
  }

  const ready = refresh(false);
  ctx.effect(() => () => {
    disposed = true;
    if (typeof disposeServer === 'function') {
      try { disposeServer(); } catch (error) { warn('could not unregister the server during disposal', error); }
      disposeServer = undefined;
    }
  }, 'playwrightme: registered server');
  ctx.effect(() => ctx.on('credentials/reference-updated', (ref) => {
    handleCredentialUpdate(ref);
  }), 'playwrightme: browser choice updates');
  return ready;
};

exports.serverConfig = serverConfig;
exports.readRuntime = readRuntime;
exports.normalizeBrowser = normalizeBrowser;
exports.USE_CHROME_REF = USE_CHROME_REF;
exports.EDGE_TOKEN_REF = EDGE_TOKEN_REF;
exports.CHROME_TOKEN_REF = CHROME_TOKEN_REF;
exports.TOKEN_ENV = TOKEN_ENV;
exports.SERVER = SERVER;
