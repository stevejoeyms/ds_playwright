'use strict';
// Synthetic checks for both halves of the plugin. No DSH process involved.
const assert = require('node:assert');
const fs = require('node:fs');
const { mkdtempSync, writeFileSync, rmSync } = require('node:fs');
const { tmpdir } = require('node:os');
const { join } = require('node:path');

const host = require('../lib/index.js');
const failures = [];
let checks=0;
async function check(name, fn) {
  checks++;
  try { await fn(); console.log('ok   ' + name); }
  catch (error) { failures.push(name + ': ' + error.message); console.log('FAIL ' + name + ' :: ' + error.message); }
}
function withRuntime(file, fn) {
  const saved = process.env.PLAYWRIGHTME_RUNTIME;
  process.env.PLAYWRIGHTME_RUNTIME = file;
  return Promise.resolve().then(fn).finally(() => {
    if (saved === undefined) delete process.env.PLAYWRIGHTME_RUNTIME;
    else process.env.PLAYWRIGHTME_RUNTIME = saved;
  });
}
function makeHostContext(resolve) {
  const calls = [];
  const listeners = {};
  const effects = [];
  let disposedCount = 0;
  const ctx = {
    mcpManager: {
      register: (name, config) => {
        calls.push({ name, config });
        return () => { disposedCount += 1; };
      },
    },
    credentials: { resolve },
    effect: (fn) => {
      const disposer = fn();
      if (typeof disposer === 'function') effects.push(disposer);
    },
    on: (event, listener) => {
      listeners[event] = listener;
      return () => {};
    },
    logger: { warn: (...args) => { throw new Error('unexpected warning: ' + args.join(' ')); } },
  };
  return { calls, listeners, effects, ctx, disposed: () => disposedCount };
}
function loadClient(options = {}) {
  const registrations = {};
  const injectedSlots = [];
  const effectLabels = [];
  const workingHistory = [];
  const messageHistory = [];
  let stateIndex = 0;
  const initialStates = options.initialStates || [];
  const react = {
    createElement: (type, props, ...children) => ({
      type,
      props,
      children: children.length === 0 ? undefined : (children.length === 1 ? children[0] : children),
    }),
    useState: (initial) => {
      const idx = stateIndex++;
      const current = idx in initialStates ? initialStates[idx] : initial;
      return [current, (next) => {
        if (idx === 2) workingHistory.push(next);
        if (idx === 3) messageHistory.push(next);
      }];
    },
    useEffect: () => {},
  };
  function render(node) {
    if (Array.isArray(node)) return node.map(render);
    if (!node || typeof node !== 'object') return node;
    if (typeof node.type === 'function') return render(node.type(node.props || {}));
    return Object.assign({}, node, {
      children: Array.isArray(node.children) ? node.children.map(render) : render(node.children),
    });
  }
  const window = { __ModuleLoader__: { load: ({ id, factory }) => {
    assert.equal(id, '@local/playwrightme-connection');
    window.__loaded = factory((name) => {
      assert.equal(name, 'react');
      return react;
    });
  } } };
  const source = fs.readFileSync(join(__dirname, '../client.js'), 'utf8');
  new Function('window', 'require', source)(window, () => react);
  const mod = window.__loaded;
  const calls = [];
  const views = {
    PLAYWRIGHTME_USE_CHROME: { configured: true, writable: true },
    PLAYWRIGHT_MCP_EXTENSION_TOKEN: { configured: false, writable: true },
    PLAYWRIGHT_MCP_EXTENSION_TOKEN_CHROME: { configured: true, writable: true },
  };
  const defaultCreds = {
    describe: async (refs) => ({ ok: true, value: Object.fromEntries(refs.map((ref) => [ref, views[ref] || { configured: false, writable: true }])) }),
    set: async (ref, value) => { calls.push(['set', ref, value]); return { ok: true }; },
    unset: async (ref) => { calls.push(['unset', ref]); return { ok: true }; },
  };
  const ctx = {
    effect: (fn, label) => { effectLabels.push(label); return fn(); },
    slots: {
      inject: (name, register) => {
        assert.notEqual(name, 'settings.section', 'must not register under settings.section');
        injectedSlots.push(name);
        return register();
      },
      register: (definition, component) => {
        registrations[definition.name] = { definition, component };
      },
    },
    connection:options.connection,
    remote: {
      credentials: Object.assign({}, defaultCreds, options.credentials || {}),
    },
  };
  mod.apply(ctx);
  return { mod, registrations, injectedSlots, effectLabels, render, calls, workingHistory, messageHistory };
}

(async () => {
  const dir = mkdtempSync(join(tmpdir(), 'pwme-plugin-'));
  try {
    const nodeExe = join(dir, 'node.exe');
    const cli = join(dir, 'cli.js');
    const runtimeFile = join(dir, 'playwrightme.json');
    writeFileSync(nodeExe, '');
    writeFileSync(cli, '');
    writeFileSync(runtimeFile, JSON.stringify({ node: nodeExe, cli }));

    await check('host: defaults to Edge when no browser marker exists', async () => {
      const h = makeHostContext(async () => undefined);
      await withRuntime(runtimeFile, () => host.apply(h.ctx));
      assert.equal(h.calls.length, 1);
      assert.equal(h.calls[0].name, 'playwright_me');
      assert.equal(h.calls[0].config.transport, 'stdio');
      assert.equal(h.calls[0].config.command, nodeExe);
      assert.deepEqual(h.calls[0].config.args, [cli, '--extension', '--browser', 'msedge']);
      assert.equal(h.calls[0].config.env.PLAYWRIGHT_MCP_EXTENSION_TOKEN, '$' + '{credential:PLAYWRIGHT_MCP_EXTENSION_TOKEN}');
      assert.equal(typeof h.listeners['credentials/reference-updated'], 'function');
    });

    await check('host: probes active saved token exactly once and never probes clear', async()=>{
      let saved=true, runs=0, tool;
      const h=makeHostContext(async ref=>ref===host.EDGE_TOKEN_REF && saved?{value:'fake-secret'}:undefined);
      h.ctx.tools={guard(){},get:()=>tool};
      const policy=require('../lib/policy');
      const prior=policy.remote;
      let handler;
      policy.remote=async(_,rpc)=>{handler=rpc;};
      try {
        await withRuntime(runtimeFile,()=>host.apply(h.ctx));
        const original=h.ctx.mcpManager.register;
        h.ctx.mcpManager.register=(...args)=>{
          tool={execute:async({code})=>{
            runs++;
            assert(!code.includes('fake-secret'));
            const marker=code.match(/"([a-f0-9]{32})"/)[1];
            return {content:[{text:'### Result\n"found-'+marker+'"'}]};
          }};
          return original(...args);
        };
        h.listeners['credentials/reference-updated'](host.EDGE_TOKEN_REF);
        assert.equal(await handler('msedge','saved'),'passed');
        assert.equal(runs,1);
        saved=false;
        h.listeners['credentials/reference-updated'](host.EDGE_TOKEN_REF);
        assert.equal(await handler('msedge','saved'),'credentials');
        assert.equal(runs,1);
      } finally {policy.remote=prior;}
    });

    await check('host: Chrome marker selects Chrome and its own token reference', async () => {
      const h = makeHostContext(async (ref) => ref === host.USE_CHROME_REF ? { value: '1' } : undefined);
      await withRuntime(runtimeFile, () => host.apply(h.ctx));
      assert.equal(h.calls.length, 1);
      assert.deepEqual(h.calls[0].config.args, [cli, '--extension', '--browser', 'chrome']);
      assert.equal(h.calls[0].config.env.PLAYWRIGHT_MCP_EXTENSION_TOKEN, '$' + '{credential:PLAYWRIGHT_MCP_EXTENSION_TOKEN_CHROME}');
      assert.equal(Object.keys(h.calls[0].config.env).length, 1);
    });

    await check('host: browser marker change remounts the server without restart', async () => {
      let useChrome = false;
      const h = makeHostContext(async (ref) => useChrome && ref === host.USE_CHROME_REF ? { value: '1' } : undefined);
      await withRuntime(runtimeFile, () => host.apply(h.ctx));
      assert.deepEqual(h.calls[0].config.args, [cli, '--extension', '--browser', 'msedge']);
      useChrome = true;
      h.listeners['credentials/reference-updated'](host.USE_CHROME_REF);
      await new Promise((resolve) => setTimeout(resolve, 40));
      assert.equal(h.calls.length, 2, 'a marker change registers a second server');
      assert.deepEqual(h.calls[1].config.args, [cli, '--extension', '--browser', 'chrome']);
      assert.equal(h.disposed(), 1, 'the previous registration is disposed first');
      h.listeners['credentials/reference-updated'](host.USE_CHROME_REF);
      await new Promise((resolve) => setTimeout(resolve, 40));
      assert.equal(h.calls.length, 2, 'a repeated marker notification keeps the live registration');
    });

    await check('host: relative descriptor paths resolve from descriptor directory', async () => {
      const relocated = join(dir, 'relocated');
      fs.mkdirSync(join(relocated, 'node_modules', '@playwright', 'mcp'), { recursive: true });
      fs.mkdirSync(join(relocated, 'node'), { recursive: true });
      writeFileSync(join(relocated, 'node', 'node.exe'), '');
      writeFileSync(join(relocated, 'node_modules', '@playwright', 'mcp', 'cli.js'), '');
      const descriptor = join(relocated, 'playwrightme.json');
      writeFileSync(descriptor, JSON.stringify({ node: 'node/node.exe', cli: 'node_modules/@playwright/mcp/cli.js' }));
      const invalid = join(relocated, 'invalid.json');
      for (const node of ['', '.', 'missing.exe']) {
        writeFileSync(invalid, JSON.stringify({ node, cli: 'node/node.exe' }));
        assert.equal(host.readRuntime({ PLAYWRIGHTME_RUNTIME: invalid }), undefined);
      }
      const runtime = host.readRuntime({ PLAYWRIGHTME_RUNTIME: invalid, DSH_HOME: relocated });
      assert.equal(runtime.node, join(relocated, 'node', 'node.exe'));
      assert.equal(runtime.cli, join(relocated, 'node_modules', '@playwright', 'mcp', 'cli.js'));
    });

    await check('host: stays quiet without a runtime', async () => {
      const warnings = [];
      const ctx = {
        mcpManager: { register: () => { throw new Error('should not register'); } },
        credentials: { resolve: async () => undefined },
        effect: () => {},
        on: () => () => {},
        logger: { warn: (m) => warnings.push(m) },
      };
      await withRuntime(join(dir, 'missing.json'), () => host.apply(ctx));
      assert.equal(warnings.length, 1);
      assert.match(String(warnings[0]), /runtime unavailable/i);
    });

    await check('client: AC-07 registers left sidebar launcher and main panel with matching key', async () => {
      const { mod, registrations, injectedSlots, effectLabels, render, calls } = loadClient();
      assert.equal(typeof mod.apply, 'function');
      assert.deepEqual(mod.inject, ['connection', 'slots', 'locale', 'remote', 'remote.credentials']);
      assert.deepEqual(injectedSlots, ['main', 'sidebar.panellist']);
      assert.equal(effectLabels.length, 2);

      const mainReg = registrations.main;
      const sideReg = registrations['sidebar.panellist'];
      assert.equal(mainReg.definition.key, 'playwrightme');
      assert.equal(sideReg.definition.id, 'playwrightme');
      assert.equal(sideReg.definition.label(), '浏览器连接');

      const icon = sideReg.component({ size: 18 });
      assert.equal(icon.type, 'svg');
      assert.equal(icon.props.width, 18);

      const rawTree = mainReg.component();
      const api = rawTree.props;
      const status = await api.readStatus();
      assert.equal(status.ok, true);
      assert.equal(status.browser, 'chrome');
      assert.equal(status.chrome, true);
      assert.equal(status.edge, false);

      assert.deepEqual(await api.save('tok', 'chrome'), { ok: true });
      assert.deepEqual(calls.pop(), ['set', 'PLAYWRIGHT_MCP_EXTENSION_TOKEN_CHROME', 'tok']);
      assert.deepEqual(await api.clear('msedge'), { ok: true });
      assert.deepEqual(calls.pop(), ['unset', 'PLAYWRIGHT_MCP_EXTENSION_TOKEN']);
      assert.deepEqual(await api.selectBrowser('chrome'), { ok: true });
      assert.deepEqual(calls.pop(), ['set', 'PLAYWRIGHTME_USE_CHROME', '1']);
      assert.deepEqual(await api.selectBrowser('msedge'), { ok: true });
      assert.deepEqual(calls.pop(), ['unset', 'PLAYWRIGHTME_USE_CHROME']);

      const tree = render(rawTree);
      assert.ok(tree && tree.type === 'div');
      function find(node, type) {
        if (!node || typeof node !== 'object') return undefined;
        if (node.type === type) return node;
        for (const child of Array.isArray(node.children) ? node.children : []) {
          const hit = find(child, type);
          if (hit !== undefined) return hit;
        }
        return undefined;
      }
      const heading = find(tree, 'h2');
      assert.ok(heading && heading.children === '浏览器连接');
      const select = find(tree, 'select');
      assert.ok(select, 'browser select is rendered');
      assert.equal(select.props.value, 'msedge');
      const options = select.children.map((option) => option.props.value);
      assert.deepEqual(options, ['msedge', 'chrome']);
    });

    await check('host: AC-01 active Edge token update remounts server', async () => {
      const h = makeHostContext(async () => undefined);
      await withRuntime(runtimeFile, () => host.apply(h.ctx));
      assert.equal(h.calls.length, 1);
      h.listeners['credentials/reference-updated'](host.EDGE_TOKEN_REF);
      await new Promise((resolve) => setTimeout(resolve, 40));
      assert.equal(h.calls.length, 2, 'active Edge token update remounts');
      assert.equal(h.disposed(), 1, 'prior registration disposed first');
      assert.deepEqual(h.calls[1].config.args, [cli, '--extension', '--browser', 'msedge']);
    });

    await check('host: AC-02 inactive Chrome token update causes zero side effects', async () => {
      const h = makeHostContext(async () => undefined);
      await withRuntime(runtimeFile, () => host.apply(h.ctx));
      assert.equal(h.calls.length, 1);
      h.listeners['credentials/reference-updated'](host.CHROME_TOKEN_REF);
      await new Promise((resolve) => setTimeout(resolve, 40));
      assert.equal(h.calls.length, 1, 'inactive browser token update must not remount');
      assert.equal(h.disposed(), 0);
    });

    await check('host: AC-03 active Chrome token update remounts Chrome server', async () => {
      const h = makeHostContext(async (ref) => ref === host.USE_CHROME_REF ? { value: '1' } : undefined);
      await withRuntime(runtimeFile, () => host.apply(h.ctx));
      assert.equal(h.calls.length, 1);
      h.listeners['credentials/reference-updated'](host.CHROME_TOKEN_REF);
      await new Promise((resolve) => setTimeout(resolve, 40));
      assert.equal(h.calls.length, 2);
      assert.equal(h.disposed(), 1);
      assert.deepEqual(h.calls[1].config.args, [cli, '--extension', '--browser', 'chrome']);
    });

    await check('host: concurrent marker and token events serialize cleanly', async () => {
      let useChrome = false;
      const h = makeHostContext(async (ref) => useChrome && ref === host.USE_CHROME_REF ? { value: '1' } : undefined);
      await withRuntime(runtimeFile, () => host.apply(h.ctx));
      useChrome = true;
      h.listeners['credentials/reference-updated'](host.USE_CHROME_REF);
      h.listeners['credentials/reference-updated'](host.CHROME_TOKEN_REF);
      await new Promise((resolve) => setTimeout(resolve, 60));
      assert.equal(h.calls.length, 3);
      assert.equal(h.disposed(), 2);
      assert.deepEqual(h.calls[2].config.args, [cli, '--extension', '--browser', 'chrome']);
    });

    await check('client: AC-04/05 shell-prefixed token normalization and empty rejection', async () => {
      function findBtn(node, text) {
        if (!node || typeof node !== 'object') return undefined;
        if (node.type === 'button' && node.children === text) return node;
        for (const child of Array.isArray(node.children) ? node.children : []) {
          const hit = findBtn(child, text);
          if (hit) return hit;
        }
        return undefined;
      }
      for (const raw of [
        'export PLAYWRIGHT_MCP_EXTENSION_TOKEN="tok-123"',
        "$env:PLAYWRIGHT_MCP_EXTENSION_TOKEN='tok-123'",
        'set PLAYWRIGHT_MCP_EXTENSION_TOKEN=tok-123',
      ]) {
        const { registrations, render, calls } = loadClient({
          initialStates: [{ loading: false, browser: 'msedge', configured: false, writable: true, edge: false, chrome: false, canSwitch: true, error: '' }, raw, false, ''],
        });
        const tree = render(registrations.main.component());
        const saveBtn = findBtn(tree, '保存 / 替换');
        await saveBtn.props.onClick();
        assert.deepEqual(calls.pop(), ['set', 'PLAYWRIGHT_MCP_EXTENSION_TOKEN', 'tok-123']);
      }
      for (const emptyRaw of ['PLAYWRIGHT_MCP_EXTENSION_TOKEN=', '   ', 'export PLAYWRIGHT_MCP_EXTENSION_TOKEN=""']) {
        const { registrations, render, calls } = loadClient({
          initialStates: [{ loading: false, browser: 'msedge', configured: false, writable: true, edge: false, chrome: false, canSwitch: true, error: '' }, emptyRaw, false, ''],
        });
        const tree = render(registrations.main.component());
        const saveBtn = findBtn(tree, '保存 / 替换');
        await saveBtn.props.onClick();
        assert.equal(calls.length, 0, 'empty normalized token must not call credentials.set');
      }
    });

    await check('client: automatic and manual probes preserve saved state and release UI',async()=>{
      const modes=[];
      const ui=loadClient({
        initialStates:[{loading:false,browser:'msedge',configured:true,writable:true,edge:true,chrome:false,canSwitch:true,error:''},'synthetic',false,''],
        connection:{rpc:{call:async(path,method,{args})=>{
          assert.equal(method,'playwrightme/check');
          assert.deepEqual(Object.keys(args),['browser','mode']);
          modes.push(args.mode);
          return {status:'timeout'};
        }}}
      });
      const card=ui.render(ui.registrations.main.component());
      function button(node,text){
        if (!node || typeof node!=='object') return;
        if (node.type==='button' && node.children===text) return node;
        if (Array.isArray(node.children)) return node.children.map(child=>button(child,text)).find(Boolean);
      }
      await button(card,'保存 / 替换').props.onClick();
      assert.match(ui.messageHistory.at(-1),/已保存.*超时/);
      await button(card,'测试连接').props.onClick();
      assert.deepEqual(modes,['saved','manual']);
      assert.equal(ui.workingHistory.at(-1),false);
    });

    await check('client: AC-06 IPC rejection releases working lock', async () => {
      function findBtn(node, text) {
        if (!node || typeof node !== 'object') return undefined;
        if (node.type === 'button' && node.children === text) return node;
        for (const child of Array.isArray(node.children) ? node.children : []) {
          const hit = findBtn(child, text);
          if (hit) return hit;
        }
        return undefined;
      }
      const { registrations, render, workingHistory, messageHistory } = loadClient({
        initialStates: [{ loading: false, browser: 'msedge', configured: false, writable: true, edge: false, chrome: false, canSwitch: true, error: '' }, 'tok-xyz', false, ''],
        credentials: {
          set: async () => { throw new Error('IPC disconnected'); },
        },
      });
      const tree = render(registrations.main.component());
      const saveBtn = findBtn(tree, '保存 / 替换');
      await saveBtn.props.onClick();
      assert.deepEqual(workingHistory, [true, false], 'working lock must be released on rejection');
      assert.ok(messageHistory.some((m) => m && m.includes('失败')), 'failure message shown');
    });

    await check('client: AC-12 strict RPC envelope unwrapping rejects malformed or failed envelopes', async () => {
      function findBtn(node, text) {
        if (!node || typeof node !== 'object') return undefined;
        if (node.type === 'button' && node.children === text) return node;
        for (const child of Array.isArray(node.children) ? node.children : []) {
          const hit = findBtn(child, text);
          if (hit) return hit;
        }
        return undefined;
      }
      const responses = [
        { ok: true, value: { status: 'passed' } },
        { ok: false, value: { status: 'passed' } },
        { ok: true, value: {}, status: 'passed' },
        { status: 'unavailable' },
        { status: 'custom_unknown' },
      ];
      let idx = 0;
      const ui = loadClient({
        initialStates: [{ loading: false, browser: 'msedge', configured: true, writable: true, edge: true, chrome: false, canSwitch: true, error: '' }, '', false, ''],
        connection: { rpc: { call: async () => responses[idx++] } },
      });
      const testBtn = findBtn(ui.render(ui.registrations.main.component()), '测试连接');
      await testBtn.props.onClick();
      assert.match(ui.messageHistory.at(-1), /连接通过/);
      for (let i = 1; i < responses.length; i++) {
        await testBtn.props.onClick();
        const msg = ui.messageHistory.at(-1);
        assert.doesNotMatch(msg, /连接通过/, 'non-passing response #' + i + ' must not show passed');
        assert.match(msg, /测试不可用/, 'non-passing response #' + i + ' must show unavailable');
      }
    });

    await check('client: AC-13 minimalist UI copy, T2 security notice, SSOT manifest and locale metadata', async () => {
      function collectText(node, out = []) {
        if (typeof node === 'string') { out.push(node); return out; }
        if (!node || typeof node !== 'object') return out;
        for (const child of Array.isArray(node.children) ? node.children : [node.children]) collectText(child, out);
        return out;
      }
      const ui = loadClient({
        initialStates: [{ loading: false, browser: 'msedge', configured: true, writable: true, edge: true, chrome: false, canSwitch: true, error: '' }, '', false, ''],
      });
      const rendered = collectText(ui.render(ui.registrations.main.component())).join('\n');
      assert.doesNotMatch(rendered, /重启 Harness|首次安装或升级|本地搜索并关闭/);
      assert.match(rendered, /Edge 已保存 · Chrome 未保存/);
      assert.match(rendered, /DSH 凭据存储/);
      assert.match(rendered, /启动参数/);
      assert.match(rendered, /EDR/);
      assert.match(rendered, /受管设备/);

      const pluginRoot = join(__dirname, '..');
      assert.equal(fs.existsSync(join(pluginRoot, 'client.js')), true, 'package-root client.js exists');
      assert.equal(fs.existsSync(join(pluginRoot, 'lib', 'client.js')), false, 'duplicate lib/client.js removed');
      const pkg = JSON.parse(fs.readFileSync(join(pluginRoot, 'package.json'), 'utf8'));
      assert.equal(pkg.exports['./client'], './client.js');
      assert.equal(pkg.exports['./locale/*.json'], './locale/*.json');
      assert.ok(pkg.files.includes('client.js') && pkg.files.includes('locale'));
      assert.match(pkg.engines.dsh, /0\.2\.2-rc\.5/);
      assert.match(pkg.engines.dsh, /0\.3\.0-rc\.1/);
      for (const lang of ['zh', 'en']) {
        const locale = JSON.parse(fs.readFileSync(join(pluginRoot, 'locale', lang + '.json'), 'utf8'));
        assert.ok(locale.meta?.title?.trim(), lang + ' meta.title non-empty');
        assert.ok(locale.meta?.description?.trim(), lang + ' meta.description non-empty');
      }
    });

    await check('release: package.json version is 0.1.13 and host exports the same version', async () => {
      const pkg = JSON.parse(fs.readFileSync(join(__dirname, '..', 'package.json'), 'utf8'));
      assert.equal(pkg.version, '0.1.13');
      assert.equal(require('../lib/index').version, pkg.version);
    });

    await check('release: README documents prompt, options, notice prefixes, reasons and known limits', async () => {
      const notices = require('../lib/notices');
      const readmePath = join(__dirname, '..', 'README.md');
      assert.ok(fs.existsSync(readmePath), 'README.md exists in plugin root');
      const readme = fs.readFileSync(readmePath, 'utf8');
      assert.match(readme, /^#{1,6}\s*已知限制\s*$/m, 'README has a 已知限制 heading');
      const required = [
        notices.PROMPT.question('{网站}'),
        ...notices.PROMPT.options,
        '「未执行，可以再试一次」',
        '「已拒绝，不会重试」',
        ...Object.values(notices.RETRYABLE),
        ...Object.values(notices.FINAL),
      ];
      for (const text of required) assert.ok(readme.includes(text), 'README missing: ' + text);
    });
  } finally {
    rmSync(dir, { recursive: true, force: true });
  }

  if (failures.length) { console.log('SMOKE FAIL'); process.exit(1); }
  console.log('SMOKE PASS ('+checks+' checks)');
})();
