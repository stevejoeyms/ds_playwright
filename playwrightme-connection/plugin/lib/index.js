'use strict';
// Host half: register the extension-mode Playwright MCP server at load time.
// One server only. The browser choice is a small non-secret marker in the
// credential store; a marker change remounts the registration live, so the
// Settings card does not require a Harness restart for browser or token edits.
const { statSync, readFileSync } = require('node:fs');
const { join, dirname, resolve } = require('node:path');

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
exports.inject = ['mcpManager', 'credentials', 'tools'];
exports.version = require('../package.json').version;

function readRuntime(env) {
  const candidates = [
    env.PLAYWRIGHTME_RUNTIME,
    env.DSH_HOME && join(env.DSH_HOME, 'playwrightme.json'),
    env.USERPROFILE && join(env.USERPROFILE, '.dsh', 'playwrightme.json'),
  ];
  for (const file of candidates.filter(Boolean)) {
    try {
      const { node, cli } = JSON.parse(readFileSync(file, 'utf8').replace(/^\uFEFF/, ''));
      if (![node, cli].every(value => typeof value === 'string' && value.trim())) continue;
      const base = dirname(resolve(file));
      const runtime = { node: resolve(base, node), cli: resolve(base, cli) };
      if (Object.values(runtime).every(target => statSync(target).isFile())) return runtime;
    } catch {
      // An unavailable descriptor must not prevent a valid profile fallback.
    }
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
      'unavailable');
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
  ctx.logger?.info?.('playwrightme: policy %s', exports.version);
  let disposed=false;
  let currentBrowser;
  let chain=Promise.resolve();
  const {install,remote}=require('./policy');
  const policy=ctx.tools?.guard && install(ctx);
  const runtime = readRuntime(process.env);
  const rpc=policy && remote(ctx,async(browser,mode)=>{
    if (!runtime) return 'runtime';
    await chain;
    if (disposed || browser!==currentBrowser) return 'stale';
    if (!(await ctx.credentials.resolve(BROWSERS[browser].tokenRef))?.value) return 'credentials';
    if (mode==='status') return policy.probe.status;
    if (mode==='saved' && policy.probe.status!=='idle') return policy.probe.pending || policy.probe.status;
    return policy.test();
  }).catch(()=>ctx.logger?.warn?.('playwrightme: connection check UI unavailable'));
  if (!runtime) {
    ctx.logger?.warn?.('playwrightme: runtime unavailable. Check node and cli files in playwrightme.json or set PLAYWRIGHTME_RUNTIME, then restart DSH.');
    return rpc;
  }
  if (typeof ctx.mcpManager?.register !== 'function') {
    ctx.logger?.warn?.('playwrightme: mcp-manager is not mounted; the browser connection stays unregistered.');
    return;
  }

  let disposeServer;

  function warn(message, error) {
    ctx.logger?.warn?.('playwrightme: %s: %s', message,
      'unavailable');
  }

  function mount(browser, force = false) {
    const next = normalizeBrowser(browser);
    if (disposed || (!force && next === currentBrowser)) return;
    policy?.reset();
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
        if (policy && currentBrowser===browser && (await ctx.credentials.resolve(expectedRef))?.value) {
          void policy.test();
        }
      }
    }).catch((error) => warn('token update refresh failed', error));
  }

  const ready = refresh(false);
  ctx.effect(() => () => {
    disposed = true;
    policy?.reset();
    if (typeof disposeServer === 'function') {
      try { disposeServer(); } catch (error) { warn('could not unregister the server during disposal', error); }
      disposeServer = undefined;
    }
  }, 'playwrightme: registered server');
  ctx.effect(() => ctx.on('credentials/reference-updated', (ref) => {
    handleCredentialUpdate(ref);
  }), 'playwrightme: browser choice updates');
  return Promise.all([ready,rpc]);
};

exports.serverConfig = serverConfig;
exports.readRuntime = readRuntime;
exports.normalizeBrowser = normalizeBrowser;
exports.USE_CHROME_REF = USE_CHROME_REF;
exports.EDGE_TOKEN_REF = EDGE_TOKEN_REF;
exports.CHROME_TOKEN_REF = CHROME_TOKEN_REF;
exports.TOKEN_ENV = TOKEN_ENV;
exports.SERVER = SERVER;
