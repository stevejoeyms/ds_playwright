'use strict';
const assert = require('node:assert/strict');
const test = require('node:test');
const { Probe, Consent, search, classify, READ_ACTIONS } = require('../lib/controls');
const fs = require('node:fs');
const path = require('node:path');
const { normalizeSite, extractPageUrl, SiteTracker } = require('../lib/site');
const gen = require('./gen.cjs');

// Test fixture for lib/policy.js. Policy is required lazily inside harness()
// so this file still loads while policy.js is being rewritten.
// Options:
//   answers: array of scripted replies for userQuestions.ask. Each item is a
//     label string (e.g. '本对话允许'), a function (request) => reply, or an
//     Error to throw. Strings become a valid reply for the asked question id.
//   url: URL returned by the mock browser_run_code_unsafe ('ok' mode).
//   mode: 'ok' | 'fail' | 'hang' for the mock tool.
//   noTool: when true, ctx.tools.get returns undefined.
function harness(opts = {}) {
  const listeners = {};
  let guard;
  const clock = { t: 0, now: () => clock.t, advance(ms) { clock.t += ms; } };
  const lines = [];
  const log = level => (...args) => { lines.push({ level, args }); };
  const logger = { info: log('info'), warn: log('warn'), error: log('error'), debug: log('debug') };
  const questions = [];
  const answers = [...(opts.answers || [])];
  const h = {
    clock, lines, logger, questions, answers, listeners,
    asks: 0, getCalls: [], executions: 0, executed: [],
    url: opts.url ?? 'https://example.com/',
    mode: opts.mode ?? 'ok',
    noTool: !!opts.noTool,
    tool: null,
    policy: null,
  };
  function makeTool() {
    return {
      async execute(args, { signal } = {}) {
        h.executions++;
        h.executed.push(args);
        if (h.mode === 'fail') throw new Error('mock tool failure');
        if (h.mode === 'hang') {
          return new Promise((_, reject) => {
            if (signal?.aborted) return reject(signal.reason);
            signal?.addEventListener('abort', () => reject(signal.reason), { once: true });
          });
        }
        return { content: [{ type: 'text', text: '### Result\n' + JSON.stringify(h.url) }] };
      },
    };
  }
  h.tool = makeTool();
  const ctx = {
    clock,
    on: (event, fn) => { listeners[event] = fn; },
    tools: {
      guard: fn => { guard = fn; },
      get: (...args) => {
        h.getCalls.push(args.length);
        return h.noTool ? undefined : h.tool;
      },
    },
    get: name => {
      assert.equal(name, 'userQuestions');
      return {
        ask: async request => {
          h.asks++;
          const question = request.questions?.[0];
          questions.push(question);
          const next = answers.shift();
          if (next instanceof Error) throw next;
          if (typeof next === 'function') return next(request);
          if (typeof next === 'string') return { answers: [{ id: question.id, selected: [next] }] };
          return next;
        },
      };
    },
    logger,
  };
  h.ctx = ctx;
  h.install = () => {
    if (!h.policy) h.policy = require('../lib/policy').install(ctx, { now: clock.now });
    return h.policy;
  };
  h.guard = exec => { h.install(); return guard(exec); };
  // One Browser_Tool_Call: pre-execute -> guard -> result.
  // Returns {decision, guard, result} where guard/result are undefined when
  // the precheck did not allow the call.
  h.callTool = async (server, action, args = {}, {
    session = { id: 's1' }, token = Symbol(action), signal = new AbortController().signal,
    next = async () => ({ kind: 'allow' }), result, agent,
  } = {}) => {
    h.install();
    const exec = {
      token, name: 'mcp__' + server + '__browser_' + action, arguments: args, signal,
      agent: agent ?? (session === undefined ? {} : { session }), callId: 'call-' + String(token.description ?? ''),
    };
    const decision = await listeners['tools/pre-execute'](exec, next);
    if (decision?.kind !== 'allow' && decision?.kind !== 'ask') return { exec, decision };
    const guarded = guard(exec);
    if (guarded !== undefined) return { exec, decision, guard: guarded };
    const payload = result ?? { content: [{ type: 'text', text: '### Result\nok' }] };
    listeners['tools/result'](exec, payload);
    return { exec, decision, guard: guarded, result: payload };
  };
  // Sets Current_Site for a server through a mock tools/result carrying a
  // Playwright-format page section. Uses an allowed read action (snapshot).
  h.setSite = (server, url) => h.callTool(server, 'snapshot', {}, {
    result: { content: [{ type: 'text', text: '### Page\n- Page URL: ' + url + '\n- Page Title: t\n' }] },
  });
  // Remount: reset policy state and hand out a new extension tool instance.
  h.remount = () => {
    h.install().reset();
    h.tool = makeTool();
  };
  return h;
}

test('PROBE-01/02 merge, stale, timeout, safe errors', async () => {
  let n=0;
  const probe = new Probe(25);
  const run = () => probe.start(async () => { n++; return new Promise(()=>{}); });
  const old=run();
  run();
  assert.equal(n,1);
  probe.reset();
  assert.equal(await old,'stale');
  assert.equal(await run(),'timeout');
  assert.equal(await probe.start(async()=>{ throw Error('invalid token secret'); }),'credentials');
  assert.equal(await probe.start(async()=>({content:[{text:'wrong'}]})),'incomplete');
});

test('owned page is closed even on failure, cleanup failures are visible',async()=>{
  for (const failClose of [true,false]) {
    let closes=0;
    const tab={url:()=> 'about:blank',setDefaultTimeout(){},setContent(){throw Error('blocked');},close(){closes++;if(failClose)throw Error('failed');}};
    const result=await search({context:()=>({newPage:async()=>tab})},'abc');
    assert.equal(closes,1);
    assert.equal(result,failClose?'cleanup':'restricted');
  }
});

// Feature: site-scoped-browser-consent, Property 1: Site 规范化幂等且从不抛出
// **Validates: Requirements 11.7, 2.3, 11.3**
test('Property 1: normalizeSite is idempotent and never throws', () => {
  const lowerOrNull = (s) => s === null || (typeof s === 'string' && s !== '' && s === s.toLowerCase());
  const input = gen.frequency([
    [3, gen.map(gen.httpUrl, (url) => ({ kind: 'valid', url }))],
    [3, gen.map(gen.urlWithSite, ({ url, site }) => ({ kind: 'site', url, site }))],
    [3, gen.map(gen.invalidUrl, (url) => ({ kind: 'invalid', url }))],
  ]);
  gen.forAll('P1 normalizeSite', input, ({ kind, url, site }) => {
    const s = normalizeSite(url);
    assert.ok(lowerOrNull(s), 'result must be null or a lowercase host: ' + String(s));
    if (kind === 'invalid') {
      assert.equal(s, null);
      return;
    }
    assert.notEqual(s, null);
    assert.equal(normalizeSite('http://' + s + '/'), s);
    assert.equal(normalizeSite('https://' + s + ':8443/x?y'), s);
    if (kind === 'site') assert.equal(s, site);
  }, { runs: 300 });
});
// Feature: site-scoped-browser-consent, Property 2: 页面 URL 提取往返，且不受页面内容影响
// **Validates: Requirements 2.1, 3.8**
test('Property 2: extractPageUrl round-trips Page URL regardless of page content', () => {
  // A fence cannot contain its own closing marker, so drop ``` lines from the code noise.
  const codeNoise = gen.map(gen.pageText, (t) => t.split('\n').filter((l) => !l.trimStart().startsWith('```')).join('\n'));
  const input = gen.record({
    target: gen.oneOf(gen.map(gen.urlWithSite, ({ url }) => url), gen.httpUrl),
    code: codeNoise,
    snapshot: gen.pageText,
    script: gen.pageText,
    tabs: gen.bool,
  });
  gen.forAll('P2 extractPageUrl', input, ({ target, code, snapshot, script, tabs }) => {
    const text = [
      '### Ran Playwright code', '```js', code, '```',
      '### Page', '- Page URL: ' + target, '- Page Title: t',
      '### Snapshot', '```yaml', snapshot, '```',
      '### Result', JSON.stringify(script),
    ].join('\n');
    assert.deepEqual(extractPageUrl({ content: [{ type: 'text', text }] }, { tabs }), { found: true, url: target });
  }, { runs: 200 });
});

test('extractPageUrl on real Playwright MCP samples', () => {
  const sample = (name) => ({
    content: [{ type: 'text', text: fs.readFileSync(path.join(__dirname, 'samples', name), 'utf8') }],
  });
  assert.deepEqual(extractPageUrl(sample('click.txt')), { found: true, url: 'http://127.0.0.1:59547/b?q=1#frag' });
  assert.deepEqual(extractPageUrl(sample('navigate.txt')), { found: true, url: 'http://127.0.0.1:59547/a' });
  assert.deepEqual(extractPageUrl(sample('tabs.txt'), { tabs: true }), { found: true, url: 'about:blank' });
  assert.deepEqual(extractPageUrl(sample('tabs.txt')), { found: false });
  // run_code_unsafe style output must never be read from ### Result.
  const forged = { content: [{ type: 'text', text: '### Result\n- 0: (current) [x](https://evil.invalid/)' }] };
  assert.deepEqual(extractPageUrl(forged), { found: false });

  const tracker = new SiteTracker();
  tracker.observe('playwright_me', 'click', sample('click.txt'));
  assert.equal(tracker.get('playwright_me'), '127.0.0.1');
  tracker.observe('playwright_me', 'tabs', sample('tabs.txt'));
  assert.equal(tracker.sites.has('playwright_me'), true);
  assert.equal(tracker.get('playwright_me'), null);
  tracker.observe('playwright_me', 'navigate', sample('navigate.txt'));
  tracker.observe('playwright_me', 'run_code_unsafe', forged);
  assert.equal(tracker.get('playwright_me'), '127.0.0.1');
});

// **Validates: Requirements 2.2, 2.3, 2.7, 2.8, 2.10, 11.3**
test('SiteTracker unit cases', () => {
  const text = (t) => ({ content: [{ type: 'text', text: t }] });
  const page = (url) => text(`### Page\n- Page URL: ${url}\n- Page Title: t`);
  const t = new SiteTracker();

  // Unknown by default.
  assert.equal(t.get('a'), null);

  // Tabs result with no current page -> unknown.
  t.observe('a', 'navigate', page('https://Example.com/x'));
  assert.equal(t.get('a'), 'example.com');
  t.observe('a', 'tabs', text('### Result\n- 0: [Other](https://other.test/)'));
  assert.equal(t.get('a'), null);
  t.observe('a', 'navigate', page('https://example.com/'));
  t.observe('a', 'tabs', text('### Result\nNo open tabs.'));
  assert.equal(t.get('a'), null);

  // Non-tabs result without a URL leaves Current_Site unchanged.
  t.observe('a', 'navigate', page('https://example.com/'));
  t.observe('a', 'click', text('### Result\nclicked'));
  t.observe('a', 'snapshot', text('no headings at all'));
  assert.equal(t.get('a'), 'example.com');

  // Non-http(s) page URLs -> null, no throw.
  for (const url of ['javascript:void(0)', 'about:blank', 'file:///x']) {
    t.observe('a', 'navigate', page('https://example.com/'));
    assert.doesNotThrow(() => t.observe('a', 'navigate', page(url)));
    assert.equal(t.get('a'), null, url);
  }

  // Servers are independent.
  t.observe('a', 'navigate', page('https://a.test/'));
  t.observe('b', 'navigate', page('https://b.test/'));
  assert.equal(t.get('a'), 'a.test');
  assert.equal(t.get('b'), 'b.test');
  t.observe('b', 'tabs', text('### Result\n'));
  assert.equal(t.get('a'), 'a.test');
  assert.equal(t.get('b'), null);

  // reset() makes every server unknown.
  t.observe('b', 'navigate', page('https://b.test/'));
  t.reset();
  assert.equal(t.get('a'), null);
  assert.equal(t.get('b'), null);
  assert.equal(t.sites.size, 0);

  // Malformed results never throw; non-tabs leaves state, tabs clears it.
  t.observe('a', 'navigate', page('https://a.test/'));
  for (const bad of [undefined, null, {}, { content: 'x' }, { content: [null, 5, { type: 'text' }] }]) {
    assert.doesNotThrow(() => t.observe('a', 'click', bad));
    assert.equal(t.get('a'), 'a.test');
    assert.deepEqual(extractPageUrl(bad), { found: false });
  }
  assert.doesNotThrow(() => t.observe('a', 'tabs', undefined));
  assert.equal(t.get('a'), null);
});

// Requirements 7.7–7.10, 11.9: notice wording.
test('notices: retryable/final texts, prompt wording, deny and log line', () => {
  const notices = require('../lib/notices');
  const { RETRYABLE, FINAL, PROMPT, noticeText, deny, logLine } = notices;

  const retryReasons = ['浏览器正忙', '连接测试进行中', '检查超时', '已有待确认的授权请求',
    '浏览器连接已重置', '无法确定当前网站', '无法识别当前对话'];
  const finalReasons = ['用户拒绝', '未获得有效授权', '网站已变化', '目标不是网站',
    '调用缺少放行令牌', '调用与授权时不一致'];
  assert.equal(Object.keys(RETRYABLE).length, 7);
  assert.equal(Object.keys(FINAL).length, 6);
  assert.deepEqual(Object.values(RETRYABLE).sort(), [...retryReasons].sort());
  assert.deepEqual(Object.values(FINAL).sort(), [...finalReasons].sort());

  const allReasons = [...retryReasons, ...finalReasons];
  const oldText = '浏览器操作未获许可或目标已变化。请重新核对，禁止自动重试。';
  const check = (table, prefix) => {
    for (const [code, reason] of Object.entries(table)) {
      const text = noticeText(code);
      assert.ok(text.startsWith(prefix), `${code}: ${text}`);
      assert.ok(text.includes(reason), `${code} missing reason`);
      for (const other of allReasons) {
        if (other !== reason) assert.ok(!text.includes(other), `${code} contains ${other}`);
      }
      assert.ok(!text.includes(oldText));
      assert.deepEqual(deny(code), { kind: 'deny', reason: text });
    }
  };
  check(RETRYABLE, '未执行，可以再试一次');
  check(FINAL, '已拒绝，不会重试');

  for (const bad of ['toString', 'constructor', '__proto__', 'UNKNOWN', '', undefined, null, 1]) {
    assert.throws(() => noticeText(bad), `expected throw for ${String(bad)}`);
    assert.throws(() => deny(bad));
  }

  assert.equal(PROMPT.question('a.com'), '是否允许助手在 a.com 上操作？');
  assert.deepEqual([...PROMPT.options], ['仅允许本次', '本对话允许', '拒绝']);

  assert.ok(logLine('NO_SITE', 'srv', 'browser_click', null).includes('未知'));
  assert.ok(logLine('NO_SITE', 'srv', 'browser_click', undefined).includes('未知'));
  assert.ok(logLine('DENIED', 'srv', 'browser_click', 'a.com').includes('a.com'));
});
// **Validates: Requirements 1.3, 1.4, 1.5, 1.7, 1.8, 6.4**
test('classify: read / site / invalid', () => {
  const cases = [];
  for (const name of READ_ACTIONS) cases.push([name, {}, 'read']);
  for (const action of ['list', 'select', 'new']) cases.push(['tabs', { action }, 'read']);
  cases.push(['tabs', { action: 'close' }, 'site'], ['tabs', {}, 'site'], ['tabs', undefined, 'site']);
  for (const url of [
    'https://example.com/',
    'https://example.com/account/delete',
    'https://example.com/logout?next=/',
    'https://example.com/form?action=submit&delete=1',
    'http://127.0.0.1:8080/x#y',
  ]) cases.push(['navigate', { url }, 'read']);
  for (const args of [
    undefined, {}, { url: '' }, { url: 'not a url' }, { url: 42 },
    { url: 'javascript:alert(1)' }, { url: 'file:///etc/passwd' }, { url: 'about:blank' },
    { url: 'https://user:pass@example.com/' }, { url: 'https://user@example.com/' },
  ]) cases.push(['navigate', args, 'invalid']);
  for (const name of ['run_code_unsafe', 'evaluate', 'run_code', 'click', 'type', 'fill_form',
    'select_option', 'press_key', 'unknown_action']) cases.push([name, {}, 'site']);
  for (const [name, args, expected] of cases) {
    const label = name + ' ' + JSON.stringify(args);
    assert.equal(classify(name, args), expected, label);
    // Pure: repeated calls give the same answer.
    assert.equal(classify(name, args), expected, label + ' (repeat)');
  }
  const controls = require('../lib/controls');
  assert.equal('inspectPage' in controls, false);
  assert.equal('inspector' in controls, false);
});

// Consent unit tests.
// **Validates: Requirements 4.3, 4.6, 4.8, 4.10, 9.6, 9.7, 2.6**
function deferred() {
  let resolve;
  const promise = new Promise(r => { resolve = r; });
  return { promise, resolve };
}
function consentCall(consent, { server = 'srv', sessionId = 's1', site = 'a.example', answer = '本对话允许', signal } = {}) {
  const calls = { ask: 0 };
  const result = consent.authorize({
    server, sessionId, site, signal,
    ask: async () => { calls.ask++; return typeof answer === 'function' ? answer() : answer; },
    recheck: async () => site,
  });
  return { result, calls };
}

test('Consent: concurrent authorize in same session returns PENDING', async () => {
  const c = new Consent();
  const d = deferred();
  const first = consentCall(c, { answer: () => d.promise });
  await Promise.resolve();
  const second = consentCall(c, { site: 'b.example' });
  assert.deepEqual(await second.result, { allow: false, reason: 'PENDING' });
  assert.equal(second.calls.ask, 0);
  d.resolve('仅允许本次');
  assert.deepEqual(await first.result, { allow: true });
});

test('Consent: reset during ask returns RESET and late answer grants nothing', async () => {
  const c = new Consent();
  const d = deferred();
  const first = consentCall(c, { answer: () => d.promise });
  await Promise.resolve();
  c.reset();
  d.resolve('本对话允许');
  assert.deepEqual(await first.result, { allow: false, reason: 'RESET' });
  assert.equal(c.has('srv', 's1', 'a.example'), false);
});

test('Consent: aborted signal during ask returns RESET and grants nothing', async () => {
  const c = new Consent();
  const d = deferred();
  const ac = new AbortController();
  const first = consentCall(c, { answer: () => d.promise, signal: ac.signal });
  await Promise.resolve();
  ac.abort();
  d.resolve('本对话允许');
  assert.deepEqual(await first.result, { allow: false, reason: 'RESET' });
  assert.equal(c.has('srv', 's1', 'a.example'), false);
});

test('Consent: 本对话允许 grants, 仅允许本次 does not', async () => {
  const c = new Consent();
  assert.deepEqual(await consentCall(c, { answer: '本对话允许' }).result, { allow: true });
  const again = consentCall(c, { answer: '拒绝' });
  assert.deepEqual(await again.result, { allow: true });
  assert.equal(again.calls.ask, 0);

  const once = new Consent();
  assert.deepEqual(await consentCall(once, { answer: '仅允许本次' }).result, { allow: true });
  assert.equal(once.has('srv', 's1', 'a.example'), false);
  const next = consentCall(once, { answer: '拒绝' });
  assert.deepEqual(await next.result, { allow: false, reason: 'DENIED' });
  assert.equal(next.calls.ask, 1);
});

test('Consent: grants are scoped to exact site, server and sessionId', () => {
  const c = new Consent();
  c.grant('srv', 's1', 'a.example');
  assert.equal(c.has('srv', 's1', 'a.example'), true);
  assert.equal(c.has('srv', 's1', 'sub.a.example'), false);
  assert.equal(c.has('srv', 's1', 'www.a.example'), false);
  assert.equal(c.has('other', 's1', 'a.example'), false);
  assert.equal(c.has('srv', 's2', 'a.example'), false);
  assert.equal(c.has('srv', 'S1', 'a.example'), false);

  const d = new Consent();
  d.grant('srv', 's1', 'sub.a.example');
  assert.equal(d.has('srv', 's1', 'a.example'), false);
  assert.equal(d.has('srv', 's1', 'www.a.example'), false);
});

test('Consent: grant rejects non-site keys', () => {
  const c = new Consent();
  for (const bad of [null, '', 'https://a.example', 'A.example']) {
    assert.throws(() => c.grant('srv', 's1', bad), String(bad));
  }
  assert.equal(c.grants.size, 0);
});

// Feature: site-scoped-browser-consent, Property 3: Read_Action 从不询问、从不调用 MCP
// **Validates: Requirements 1.1, 1.3, 1.4, 1.7, 6.1**
test('Property 3: Read_Action never asks and never calls MCP', async () => {
  const navUrl = gen.map(
    gen.tuple(gen.scheme, gen.anyHost, gen.port, gen.pick(['delete', 'logout', 'submit', 'account/delete', 'pay']), gen.path, gen.query),
    ([s, host, p, word, rest, q]) => s + '://' + host + p + '/' + word + rest + q,
  );
  const read = gen.frequency([
    [3, gen.map(gen.pick(READ_ACTIONS), (name) => ({ name, args: {} }))],
    [2, gen.map(gen.pick(['list', 'select', 'new']), (action) => ({ name: 'tabs', args: { action } }))],
    [2, gen.map(gen.oneOf(gen.httpUrl, navUrl), (url) => ({ name: 'navigate', args: { url } }))],
  ]);
  const input = gen.record({
    server: gen.pick(['playwright_me', 'intranet-edge', 'intranet_edge']),
    site: gen.map(gen.urlWithSite, ({ url, site }) => ({ url, site })),
    granted: gen.bool(),
    unknown: gen.bool(),
    session: gen.pick(['s1', 's2', null]),
    read,
  });
  const noTabs = { content: [{ type: 'text', text: '### Result\nNo open tabs.' }] };
  await gen.forAll('P3 read action', input, async ({ server, site, granted, unknown, session, read }) => {
    const h = harness({ answers: granted ? ['本对话允许'] : [] });
    // Prior grant state.
    if (granted) {
      await h.setSite(server, site.url);
      const g = await h.callTool(server, 'click', {}, { token: Symbol('grant') });
      assert.equal(g.decision.kind, 'allow');
      assert.equal(h.asks, 1);
    }
    // Optionally make Current_Site unknown (tabs result without a current page).
    if (unknown) await h.callTool(server, 'tabs', { action: 'list' }, { result: noTabs, token: Symbol('clear') });
    else if (!granted) await h.setSite(server, site.url);

    assert.equal(classify(read.name, read.args), 'read');
    assert.equal(classify(read.name, read.args), 'read');

    const asks = h.asks;
    const executions = h.executions;
    const opts = { token: Symbol('read') };
    if (session === null) opts.agent = {};
    else opts.session = { id: session };
    const r = await h.callTool(server, read.name, read.args, opts);
    assert.equal(r.decision.kind, 'allow');
    assert.equal(r.guard, undefined);
    assert.equal(h.asks, asks, 'read action must not ask');
    assert.equal(h.executions, executions, 'read action must not call MCP');

    // Grants unchanged: a click on the same site in s1 asks iff it was not granted.
    await h.setSite(server, site.url);
    h.answers.push('拒绝');
    const c = await h.callTool(server, 'click', {}, { token: Symbol('check') });
    assert.equal(h.asks, asks + (granted ? 0 : 1));
    assert.equal(c.decision.kind, granted ? 'allow' : 'deny');
    assert.equal(h.executions, executions);
  }, { runs: 150 });
});
// Feature: site-scoped-browser-consent, Property 4: 无效导航目标直接拒绝
// **Validates: Requirements 1.5**
test('Property 4: invalid navigate target is denied with NOT_A_SITE', async () => {
  const notices = require('../lib/notices');
  const expected = notices.deny('NOT_A_SITE');
  assert.ok(expected.reason.includes('目标不是网站'));
  const target = gen.frequency([
    [8, gen.map(gen.invalidUrl, (url) => ({ kind: 'url', url }))],
    [1, gen.constant({ kind: 'noUrl' })],
    [1, gen.constant({ kind: 'noArgs' })],
  ]);
  const input = gen.record({
    server: gen.pick(['playwright_me', 'intranet-edge', 'intranet_edge']),
    prior: gen.optional(gen.map(gen.urlWithSite, ({ url, site }) => ({ url, site }))),
    target,
  });
  // Follow-up click used to observe Current_Site; answers 拒绝.
  const followUp = async (h, server) => {
    const asks = h.asks;
    const executions = h.executions;
    h.answers.push('拒绝');
    const c = await h.callTool(server, 'click', {}, { token: Symbol('check') });
    return { asks: h.asks - asks, executions: h.executions - executions, kind: c.decision.kind, reason: c.decision.reason };
  };
  await gen.forAll('P4 invalid navigate', input, async ({ server, prior, target }) => {
    const h = harness();
    const control = harness();
    if (prior) {
      await h.setSite(server, prior.url);
      await control.setSite(server, prior.url);
    }
    const asks = h.asks;
    const executions = h.executions;
    let decision;
    if (target.kind === 'noArgs') {
      h.install();
      const exec = {
        token: Symbol('nav'), name: 'mcp__' + server + '__browser_navigate', arguments: undefined,
        signal: new AbortController().signal, agent: { session: { id: 's1' } }, callId: 'call-nav',
      };
      decision = await h.listeners['tools/pre-execute'](exec, async () => ({ kind: 'allow' }));
    } else {
      const args = target.kind === 'url' ? { url: target.url } : {};
      decision = (await h.callTool(server, 'navigate', args, { token: Symbol('nav') })).decision;
    }
    assert.deepEqual(decision, expected);
    assert.equal(h.asks, asks, 'invalid navigate must not ask');
    assert.equal(h.executions, executions, 'invalid navigate must not call MCP');
    // Current_Site unchanged: the follow-up click behaves exactly as in a harness
    // that never saw the invalid navigate.
    const got = await followUp(h, server);
    const want = await followUp(control, server);
    assert.deepEqual(got, want);
    if (prior) {
      assert.deepEqual(got, { asks: 1, executions: 0, kind: 'deny', reason: notices.deny('DENIED').reason });
      assert.equal(h.questions.at(-1).question, notices.PROMPT.question(prior.site));
    }
  }, { runs: 150 });
});
// Feature: site-scoped-browser-consent, Property 5: 询问次数与授权集合符合参考模型
// **Validates: Requirements 11.8, 1.2, 1.8, 3.4, 3.5, 3.6, 4.1, 4.2, 4.3, 4.4, 4.5, 4.6, 4.11, 7.11**
test('Property 5: ask count, allow/deny and grants match the reference model', async () => {
  const SESSIONS = ['s1', 'S1', 's2'];
  const SITE_URLS = [
    'https://example.com/', 'http://Example.com:8080/a/b?x=1', 'https://sub.example.com/',
    'https://SUB.example.com:8443/p#f', 'https://www.example.com/', 'http://other.test:3000/z',
  ];
  const INVALID = ['yes', '', '允许', new Error('ask failed')];
  const step = gen.record({
    op: gen.frequency([
      [2, gen.map(gen.pick(READ_ACTIONS), (name) => ({ type: 'read', name }))],
      [3, gen.map(gen.pick(['click', 'type', 'fill_form', 'press_key', 'select_option', 'drag']), (name) => ({ type: 'site', name }))],
      [2, gen.map(gen.pick(['run_code_unsafe', 'evaluate', 'run_code']), (name) => ({ type: 'script', name }))],
    ]),
    sessionId: gen.pick(SESSIONS),
    url: gen.pick(SITE_URLS),
    answer: gen.frequency([[6, gen.pick(['仅允许本次', '本对话允许', '拒绝'])], [2, gen.pick(INVALID)]]),
  });
  const input = gen.record({ server: gen.pick(['playwright_me', 'intranet-edge']), steps: gen.array(step, 1, 50) });

  await gen.forAll('P5 reference model', input, async ({ server, steps }) => {
    // Reference model.
    const grants = new Set();
    let modelAsks = 0;
    const model = (op, id, site, answer) => {
      if (op.type === 'read') return { ask: false, allow: true };
      const key = server + '|' + id + '|' + site;
      if (grants.has(key)) return { ask: false, allow: true };
      modelAsks++;
      if (answer === '本对话允许') grants.add(key);
      return { ask: true, allow: answer === '仅允许本次' || answer === '本对话允许' };
    };

    const h = harness();
    for (const [i, s] of steps.entries()) {
      await h.setSite(server, s.url);
      const site = normalizeSite(s.url);
      const want = model(s.op, s.sessionId, site, s.answer);
      assert.equal(h.answers.length, 0, `step ${i}: answer queue must be empty`);
      if (want.ask) h.answers.push(s.answer);
      const before = h.asks;
      const r = await h.callTool(server, s.op.name, {}, { session: { id: s.sessionId }, token: Symbol('step' + i) });
      assert.equal(h.asks - before, want.ask ? 1 : 0, `step ${i}: ask count (${s.op.name}, ${s.sessionId}, ${site})`);
      assert.equal(h.asks, modelAsks, `step ${i}: cumulative ask count`);
      assert.equal(r.decision.kind === 'allow' && r.guard === undefined, want.allow,
        `step ${i}: allow (${s.op.name}, ${s.sessionId}, ${site}, ${String(s.answer)}) -> ${JSON.stringify(r.decision)} guard=${JSON.stringify(r.guard)}`);
      if (want.ask) assert.equal(h.questions.at(-1).question, require('../lib/notices').PROMPT.question(site));
    }

    // Final grant set: probe every (id, site) pair; ungranted pairs ask once and are denied.
    const sites = [...new Set(SITE_URLS.map(normalizeSite))];
    for (const id of SESSIONS) {
      for (const site of sites) {
        await h.setSite(server, 'https://' + site + '/');
        const granted = grants.has(server + '|' + id + '|' + site);
        if (!granted) h.answers.push('拒绝');
        const before = h.asks;
        const r = await h.callTool(server, 'click', {}, { session: { id }, token: Symbol('probe') });
        assert.equal(h.asks - before, granted ? 0 : 1, `final: grant mismatch for ${id}|${site}`);
        assert.equal(r.decision.kind, granted ? 'allow' : 'deny', `final: decision for ${id}|${site}`);
      }
    }
  }, { runs: 120 });
});
// Feature: site-scoped-browser-consent, Property 6: 授权只以真实 Site 为键
// **Validates: Requirements 2.6**
test('Property 6: grants are keyed only by real Sites', async () => {
  const notices = require('../lib/notices');
  const { isSite } = require('../lib/site');
  const SITE_URLS = ['https://example.com/', 'http://Example.com:8080/a', 'https://sub.example.com/x', 'http://other.test:3000/'];
  // Hosts that look like placeholders but are syntactically valid Sites; none may ever be granted.
  const PLACEHOLDER_HOSTS = ['unknown', 'null', 'undefined'];
  const noTabs = { content: [{ type: 'text', text: '### Result\nNo open tabs.' }] };
  const state = gen.frequency([
    [3, gen.map(gen.pick(SITE_URLS), (url) => ({ kind: 'valid', url }))],
    [3, gen.map(gen.pick(SITE_URLS), (url) => ({ kind: 'unknownRead', url }))],
    [3, gen.map(gen.tuple(gen.optional(gen.pick(['about:blank', 'javascript:void(0)'])), gen.oneOf(gen.pick(['about:blank', 'javascript:void(0)']), gen.invalidUrl)),
      ([page, url]) => ({ kind: 'invalid', page, url }))],
    [3, gen.constant({ kind: 'fail' })],
    [1, gen.constant({ kind: 'hangBudget' })],
    [1, gen.constant({ kind: 'hangAbort' })],
  ]);
  const step = gen.record({ state, name: gen.pick(['click', 'type', 'run_code_unsafe', 'evaluate', 'press_key']) });
  const input = gen.record({ server: gen.pick(['playwright_me', 'intranet-edge']), steps: gen.array(step, 1, 25) });

  await gen.forAll('P6 grant keys', input, async ({ server, steps }) => {
    const h = harness();
    const shown = new Set();
    const granted = new Set();
    const questionSite = (q) => {
      const text = q?.question;
      assert.equal(typeof text, 'string');
      for (const bad of ['null', 'undefined', 'unknown']) assert.ok(!text.includes(bad), 'prompt for non-Site: ' + text);
      const m = /^是否允许助手在 (.+) 上操作？$/.exec(text);
      assert.ok(m, 'unexpected prompt: ' + text);
      assert.ok(isSite(m[1]), 'prompt site is not a Site: ' + m[1]);
      assert.equal(text, notices.PROMPT.question(m[1]));
      return m[1];
    };
    const clear = () => h.callTool(server, 'tabs', { action: 'list' }, { result: noTabs, token: Symbol('clear') });

    for (const [i, { state: s, name }] of steps.entries()) {
      h.mode = 'ok';
      let next;
      let signal = new AbortController().signal;
      if (s.kind === 'valid') {
        await h.setSite(server, s.url);
      } else {
        await clear();
        if (s.kind === 'unknownRead') h.url = s.url;
        else if (s.kind === 'invalid') {
          if (s.page) await h.setSite(server, s.page);
          h.url = s.url;
        } else if (s.kind === 'fail') h.mode = 'fail';
        else if (s.kind === 'hangBudget') {
          h.mode = 'hang';
          // Leave 5ms of budget so the internal read times out quickly.
          next = async () => { h.clock.advance(1495); return { kind: 'allow' }; };
        } else {
          h.mode = 'hang';
          const ac = new AbortController();
          signal = ac.signal;
          setTimeout(() => ac.abort(), 5);
        }
      }
      h.answers.length = 0;
      h.answers.push('本对话允许');
      const before = h.questions.length;
      const r = await h.callTool(server, name, {}, { token: Symbol('step' + i), signal, ...(next ? { next } : {}) });
      const asked = h.questions.slice(before);
      assert.ok(asked.length <= 1, `step ${i}: at most one prompt`);
      const realSite = s.kind === 'valid' || s.kind === 'unknownRead';
      if (!realSite) {
        assert.equal(asked.length, 0, `step ${i}: ${s.kind} must not prompt`);
        assert.equal(r.decision.kind, 'deny', `step ${i}: ${s.kind} must be denied`);
      }
      if (asked.length === 1) {
        const site = questionSite(asked[0]);
        assert.equal(site, normalizeSite(s.url), `step ${i}: prompt shows the Current_Site`);
        shown.add(site);
        if (r.decision.kind === 'allow') granted.add(site);
      }
    }
    h.mode = 'ok';

    // Every granted Site was shown in some prompt.
    for (const site of granted) assert.ok(shown.has(site));
    // Probe candidates: only shown-and-allowed Sites are granted; placeholders never are.
    const candidates = [...new Set([...SITE_URLS.map(normalizeSite), ...PLACEHOLDER_HOSTS])];
    for (const site of candidates) {
      await h.setSite(server, 'https://' + site + '/');
      h.answers.length = 0;
      h.answers.push('拒绝');
      const before = h.asks;
      const r = await h.callTool(server, 'click', {}, { token: Symbol('probe') });
      const isGranted = granted.has(site);
      assert.equal(h.asks - before, isGranted ? 0 : 1, `final: grant mismatch for ${site}`);
      assert.equal(r.decision.kind, isGranted ? 'allow' : 'deny', `final: decision for ${site}`);
      if (!isGranted) assert.equal(h.questions.at(-1).question, notices.PROMPT.question(site));
    }
  }, { runs: 120 });
});

// Feature: site-scoped-browser-consent, Property 7: 「仅允许本次」只放行一个令牌
// **Validates: Requirements 3.4, 9.8, 7.11**
test('Property 7: 仅允许本次 admits exactly one token', async () => {
  const notices = require('../lib/notices');
  const input = gen.record({
    server: gen.pick(['playwright_me', 'intranet-edge', 'intranet_edge']),
    site: gen.map(gen.urlWithSite, ({ url, site }) => ({ url, site })),
    name: gen.pick(['click', 'type', 'fill_form', 'press_key', 'select_option', 'run_code_unsafe', 'evaluate', 'run_code']),
    code: gen.chars('abcdefghij ();=>', 0, 20),
  });
  await gen.forAll('P7 one-shot approval', input, async ({ server, site, name, code }) => {
    const h = harness({ answers: ['仅允许本次'] });
    await h.setSite(server, site.url);
    const args = /run_code|evaluate/.test(name) ? { code: 'page => ' + code } : { ref: 'e1' };
    const r = await h.callTool(server, name, args, { token: Symbol('once') });
    assert.equal(r.decision.kind, 'allow');
    assert.equal(r.guard, undefined, 'first guard passes the token');
    assert.equal(h.asks, 1);
    assert.equal(h.guard(r.exec), notices.noticeText('MISMATCH'), 'second guard on same exec is refused');
    // Identical later call (same name/args, new token): asks again, and no grant exists.
    h.answers.push('拒绝');
    const again = await h.callTool(server, name, args, { token: Symbol('again') });
    assert.equal(h.asks, 2, 'identical call asks again');
    assert.deepEqual(again.decision, notices.deny('DENIED'));
    h.answers.push('拒绝');
    const third = await h.callTool(server, name, args, { token: Symbol('third') });
    assert.equal(h.asks, 3, 'still no grant recorded');
    assert.equal(third.decision.kind, 'deny');
    assert.equal(h.executions, 0);
  }, { runs: 100 });
});

// Feature: site-scoped-browser-consent, Property 8: 无效回答从不授权
// **Validates: Requirements 3.7, 3.8**
test('Property 8: invalid replies never grant', async () => {
  const notices = require('../lib/notices');
  const idOf = (req) => req.questions[0].id;
  const sel = (selected, extra = {}) => (req) => ({ answers: [{ id: idOf(req), selected, ...extra }] });
  const INVALID = [
    () => ({}), () => ({ answers: [] }), () => ({ answers: 'x' }), () => ({ answers: null }),
    (req) => ({ answers: [{ id: idOf(req), selected: ['本对话允许'] }, { id: idOf(req), selected: ['本对话允许'] }] }),
    (req) => ({ answers: [{ id: 'wrong-' + idOf(req), selected: ['本对话允许'] }] }),
    sel(['本对话允许'], { custom: 'x' }), sel(['本对话允许'], { custom: true }),
    sel('本对话允许'), sel(undefined), sel(null), sel([]), sel(['本对话允许', '本对话允许']), sel(['仅允许本次', '拒绝']),
    sel(['允许']), sel(['']), sel([null]), sel([42]), sel(['本对话允许 ']),
    () => { throw new Error('ask failed'); },
    () => undefined, () => null,
  ];
  const input = gen.record({
    server: gen.pick(['playwright_me', 'intranet-edge']),
    site: gen.map(gen.urlWithSite, ({ url, site }) => ({ url, site })),
    name: gen.pick(['click', 'type', 'run_code_unsafe', 'press_key']),
    bad: gen.int(0, INVALID.length - 1),
  });
  await gen.forAll('P8 invalid answers', input, async ({ server, site, name, bad }) => {
    const h = harness({ answers: [INVALID[bad]] });
    await h.setSite(server, site.url);
    const r = await h.callTool(server, name, {}, { token: Symbol('bad') });
    assert.deepEqual(r.decision, notices.deny('INVALID_ANSWER'), 'invalid case #' + bad);
    assert.equal(h.asks, 1);
    assert.equal(h.executions, 0);
    h.answers.push('拒绝');
    const next = await h.callTool(server, name, {}, { token: Symbol('next') });
    assert.equal(h.asks, 2, 'no grant: next same-site action asks again');
    assert.deepEqual(next.decision, notices.deny('DENIED'));
  }, { runs: 150 });
});

// Feature: site-scoped-browser-consent, Property 9: 回答后复核只比较 Site
// **Validates: Requirements 5.1, 5.2, 5.5, 5.7**
test('Property 9: post-answer recheck compares only the Site', async () => {
  const notices = require('../lib/notices');
  const input = gen.record({
    server: gen.pick(['playwright_me', 'intranet-edge']),
    pair: gen.hostPair,
    rel: gen.pick(['same', 'child', 'parent', 'other']),
    other: gen.lowerHostname,
    portA: gen.port, portB: gen.port, pathA: gen.path, pathB: gen.path,
    answer: gen.pick(['仅允许本次', '本对话允许']),
    name: gen.pick(['click', 'run_code_unsafe']),
  });
  await gen.forAll('P9 recheck', input, async ({ server, pair, rel, other, portA, portB, pathA, pathB, answer, name }) => {
    const a = pair.parent;
    let b = a;
    if (rel === 'child') b = pair.child;
    else if (rel === 'other') b = other === a ? 'zz-' + other : other;
    const urlA = 'https://' + a + portA + pathA;
    let urlB = 'http://' + b.toUpperCase() + portB + pathB;
    let hostA = a;
    if (rel === 'parent') { hostA = pair.child; b = pair.parent; urlB = 'http://' + b.toUpperCase() + portB + pathB; }
    const startUrl = rel === 'parent' ? 'https://' + hostA + portA + pathA : urlA;
    const same = hostA === b;
    const h = harness();
    await h.setSite(server, startUrl);
    h.answers.push(async (req) => {
      await h.setSite(server, urlB);
      return { answers: [{ id: req.questions[0].id, selected: [answer] }] };
    });
    const r = await h.callTool(server, name, {}, { token: Symbol('p9') });
    assert.equal(h.asks, 1);
    if (same) assert.equal(r.decision.kind, 'allow', `${hostA} vs ${b}`);
    else assert.deepEqual(r.decision, notices.deny('SITE_CHANGED'), `${hostA} vs ${b}`);
    // Grant probes.
    const probe = async (host) => {
      await h.setSite(server, 'https://' + host + '/');
      h.answers.push('拒绝');
      const before = h.asks;
      await h.callTool(server, 'click', {}, { token: Symbol('probe') });
      return h.asks - before === 0;
    };
    const grantedA = await probe(hostA);
    const grantedB = hostA === b ? grantedA : await probe(b);
    assert.equal(grantedA, same && answer === '本对话允许', 'grant for a');
    if (!same) assert.equal(grantedB, false, 'no grant for b');
  }, { runs: 150 });
});

// Feature: site-scoped-browser-consent, Property 10: Admission_Guard 拒绝任何变化和重复使用
// **Validates: Requirements 9.2, 9.3, 9.4**
test('Property 10: Admission_Guard rejects any change and reuse', async () => {
  const notices = require('../lib/notices');
  const ACTIONS = ['click', 'type', 'fill_form', 'press_key', 'select_option', 'run_code_unsafe', 'evaluate', 'snapshot', 'take_screenshot', 'navigate'];
  const keyGen = gen.pick(['ref', 'element', 'text', 'code', 'url', 'value']);
  const input = gen.record({
    server: gen.pick(['playwright_me', 'intranet-edge']),
    url: gen.map(gen.urlWithSite, ({ url }) => url),
    name: gen.pick(ACTIONS),
    args: gen.map(gen.array(gen.tuple(keyGen, gen.chars('abc12 ', 0, 6)), 1, 4), (kv) => Object.fromEntries(kv)),
    mutation: gen.pick(['none', 'name', 'addKey', 'removeKey', 'changeKey', 'epoch']),
    other: gen.pick(ACTIONS),
    extraKey: gen.pick(['extra', 'zz', 'ref2']),
  });
  await gen.forAll('P10 admission guard', input, async ({ server, url, name, args, mutation, other, extraKey }) => {
    const h = harness({ answers: ['本对话允许'] });
    h.install();
    await h.setSite(server, url);
    const full = 'mcp__' + server + '__browser_';
    const callArgs = name === 'navigate' ? { ...args, url: 'https://example.com/' } : args;
    const exec = {
      token: Symbol('p10'), name: full + name, arguments: JSON.parse(JSON.stringify(callArgs)),
      signal: new AbortController().signal, agent: { session: { id: 's1' } }, callId: 'c',
    };
    const decision = await h.listeners['tools/pre-execute'](exec, async () => ({ kind: 'allow' }));
    assert.equal(decision.kind, 'allow');
    let want;
    if (mutation === 'name') { exec.name = full + (other === name ? name + '_x' : other); want = 'MISMATCH'; }
    else if (mutation === 'addKey') { exec.arguments[extraKey + '_new'] = 1; want = 'MISMATCH'; }
    else if (mutation === 'removeKey') { delete exec.arguments[Object.keys(exec.arguments)[0]]; want = 'MISMATCH'; }
    else if (mutation === 'changeKey') { const k = Object.keys(exec.arguments)[0]; exec.arguments[k] = String(exec.arguments[k]) + 'x'; want = 'MISMATCH'; }
    else if (mutation === 'epoch') { h.remount(); want = 'RESET'; }
    const guarded = h.guard(exec);
    if (want) {
      assert.equal(guarded, notices.noticeText(want), mutation);
      // Busy released: next call on the server is not BUSY.
      const next = await h.callTool(server, 'snapshot', {}, { token: Symbol('next'), result: { content: [{ type: 'text', text: '### Page\n- Page URL: https://example.com/\n' }] } });
      assert.equal(next.decision.kind, 'allow', 'busy released after ' + mutation);
      assert.equal(h.guard(exec), notices.noticeText('MISMATCH'), 'token is not reusable');
    } else {
      assert.equal(guarded, undefined, 'unmodified call passes once');
      assert.equal(h.guard(exec), notices.noticeText('MISMATCH'), 'second use of the same token is refused');
      h.listeners['tools/result'](exec, { content: [{ type: 'text', text: 'ok' }] });
      const next = await h.callTool(server, 'snapshot', {}, { token: Symbol('next') });
      assert.equal(next.decision.kind, 'allow');
    }
  }, { runs: 150 });
});

// Feature: site-scoped-browser-consent, Property 11: 询问、提示和日志不泄露敏感内容
// **Validates: Requirements 3.9, 7.12, 7.13**
test('Property 11: prompts, notices and logs never leak sensitive content', async () => {
  const notices = require('../lib/notices');
  const digits = gen.chars('0123456789', 6, 10);
  const input = gen.record({
    server: gen.pick(['playwright_me', 'intranet-edge']),
    host: gen.lowerHostname, port: gen.port,
    ids: gen.tuple(digits, digits, digits, digits, digits, digits),
    name: gen.pick(['click', 'type', 'fill_form', 'run_code_unsafe', 'evaluate', 'press_key']),
  });
  await gen.forAll('P11 no leaks', input, async ({ server, host, port, ids, name }) => {
    const [p, q, f, v, t, s] = ids;
    const secrets = ['PATH' + p, 'QUERY' + q, 'FRAG' + f, 'VALUE' + v, 'TYPED' + t, 'SCRIPT' + s];
    const url = 'https://' + host + port + '/' + secrets[0] + '/x?k=' + secrets[1] + '#' + secrets[2];
    const args = { ref: 'e1', url, value: secrets[3], text: secrets[4], code: 'page => ' + secrets[5],
      fields: [{ name: 'f', value: secrets[3] }], values: [secrets[3]] };
    const h = harness();
    const outputs = [];
    const decide = async (answer, opts = {}) => {
      await h.setSite(server, url);
      if (answer !== undefined) h.answers.push(answer);
      const r = await h.callTool(server, name, args, { token: Symbol('p11'), ...opts });
      if (r.decision?.reason) outputs.push(r.decision.reason);
      return r;
    };
    await decide('拒绝');
    await decide(() => ({ answers: [] }));
    const once = await decide('仅允许本次');
    outputs.push(h.guard(once.exec));
    await decide(async (req) => { await h.setSite(server, 'http://other.test/'); return { answers: [{ id: req.questions[0].id, selected: ['本对话允许'] }] }; });
    await decide('拒绝', { session: {} });
    await decide(undefined, { session: { id: '' } });
    const bad = await h.callTool(server, 'navigate', { url: 'file:///' + secrets[0] + '?' + secrets[1] + '#' + secrets[2] }, { token: Symbol('nav') });
    outputs.push(bad.decision.reason);
    h.mode = 'fail';
    await h.callTool(server, 'tabs', { action: 'list' }, { token: Symbol('clr'), result: { content: [{ type: 'text', text: 'none' }] } });
    const nosite = await h.callTool(server, name, args, { token: Symbol('nosite') });
    outputs.push(nosite.decision.reason);
    h.mode = 'ok';
    // Grant on the original site, then a mismatching call.
    await h.setSite(server, url);
    h.answers.push('本对话允许');
    await h.callTool(server, name, args, { token: Symbol('grant') });

    const shown = h.questions.map((x) => x.question + '\n' + x.detail);
    assert.ok(shown.length >= 1 && shown.every((x) => x.includes(name) || x.includes('是否允许助手在')));
    const corpus = [...shown, ...outputs, JSON.stringify(h.lines)].join('\n');
    for (const secret of secrets) assert.ok(!corpus.includes(secret), 'leaked ' + secret);
    assert.ok(shown.some((x) => x.includes(notices.PROMPT.question(host))), 'prompt names the site');
    assert.ok(h.lines.length > 0, 'denials are logged');
  }, { runs: 100 });
});

// ---------------------------------------------------------------------------
// Tasks 7.14-7.16: notices, internal reads, session/remount/busy behaviour.
// ---------------------------------------------------------------------------
const tick = () => new Promise((r) => setImmediate(r));
const allowNext = async () => ({ kind: 'allow' });
const choose = (label, id) => (req) => ({ answers: [{ id: id ?? req.questions[0].id, selected: [label] }] });
const answerAfter = (promise, label) => (req) => promise.then(() => choose(label)(req));
// Runs only the precheck listener (no guard/result), so busy stays set on allow.
async function pre(h, server, action, args = {}, o = {}) {
  h.install();
  const exec = {
    token: 'token' in o ? o.token : Symbol(action), name: 'mcp__' + server + '__browser_' + action, arguments: args,
    signal: o.signal ?? new AbortController().signal, agent: o.agent ?? { session: { id: o.id ?? 's1' } }, callId: 'c',
  };
  const decision = await h.listeners['tools/pre-execute'](exec, o.next ?? allowNext);
  return { exec, decision };
}
async function grantSite(h, server, url, id = 's1') {
  await h.setSite(server, url);
  h.answers.push('本对话允许');
  const r = await h.callTool(server, 'click', {}, { session: { id }, token: Symbol('grant') });
  assert.equal(r.decision.kind, 'allow');
}
const OLD_TEXT = '浏览器操作未获许可或目标已变化';
const SCRIPTS = ['run_code_unsafe', 'evaluate', 'run_code'];

// **Validates: Requirements 7.1, 7.2, 7.3, 7.4, 7.7, 7.8, 7.9, 11.9**
test('7.14 every retryable and final reason maps to its own notice text', async () => {
  const notices = require('../lib/notices');
  const U = 'https://example.com/';
  const cases = {
    BUSY: async () => {
      const h = harness();
      await grantSite(h, 'playwright_me', U);
      await pre(h, 'playwright_me', 'click');
      return (await pre(h, 'playwright_me', 'click')).decision.reason;
    },
    PROBING: async () => {
      const h = harness({ mode: 'hang' });
      h.install();
      h.policy.probe.start(() => new Promise(() => {}));
      const r = (await pre(h, 'playwright_me', 'click')).decision.reason;
      h.policy.probe.reset();
      return r;
    },
    TIMEOUT: async () => {
      const h = harness();
      await h.setSite('playwright_me', U);
      return (await h.callTool('playwright_me', 'click', {}, { next: async () => { h.clock.advance(1600); return { kind: 'allow' }; } })).decision.reason;
    },
    PENDING: async () => {
      const h = harness();
      await h.setSite('playwright_me', U);
      let release;
      const gate = new Promise((r) => { release = r; });
      h.answers.push(answerAfter(gate, '拒绝'));
      const first = h.callTool('playwright_me', 'click', {}, { token: Symbol('first') });
      await tick();
      const second = (await h.callTool('playwright_me', 'click', {}, { token: Symbol('second') })).decision.reason;
      assert.equal(h.asks, 1);
      release();
      await first;
      return second;
    },
    RESET: async () => {
      const h = harness();
      await h.setSite('playwright_me', U);
      h.answers.push((req) => { h.remount(); return choose('本对话允许')(req); });
      return (await h.callTool('playwright_me', 'click')).decision.reason;
    },
    NO_SITE: async () => {
      const h = harness({ noTool: true });
      return (await h.callTool('playwright_me', 'click')).decision.reason;
    },
    NO_SESSION: async () => (await harness().callTool('playwright_me', 'click', {}, { session: {} })).decision.reason,
    DENIED: async () => {
      const h = harness({ answers: ['拒绝'] });
      await h.setSite('playwright_me', U);
      return (await h.callTool('playwright_me', 'click')).decision.reason;
    },
    INVALID_ANSWER: async () => {
      const h = harness({ answers: ['yes'] });
      await h.setSite('playwright_me', U);
      return (await h.callTool('playwright_me', 'click')).decision.reason;
    },
    SITE_CHANGED: async () => {
      const h = harness();
      await h.setSite('playwright_me', U);
      h.answers.push(async (req) => { await h.setSite('playwright_me', 'https://other.test/'); return choose('本对话允许')(req); });
      return (await h.callTool('playwright_me', 'click')).decision.reason;
    },
    NOT_A_SITE: async () => (await harness().callTool('playwright_me', 'navigate', { url: 'file:///x' })).decision.reason,
    NO_TOKEN: async () => (await harness().callTool('playwright_me', 'click', {}, { token: '' })).decision.reason,
    MISMATCH: async () => {
      const h = harness();
      await grantSite(h, 'playwright_me', U);
      const { exec, decision } = await pre(h, 'playwright_me', 'click', { ref: 'e1' });
      assert.equal(decision.kind, 'allow');
      exec.arguments = { ref: 'e2' };
      return h.guard(exec);
    },
  };
  const codes = [...Object.keys(notices.RETRYABLE), ...Object.keys(notices.FINAL)];
  assert.deepEqual(Object.keys(cases).sort(), [...codes].sort());
  for (const code of codes) {
    const text = await cases[code]();
    assert.equal(text, notices.noticeText(code), code);
    assert.ok(!text.includes(OLD_TEXT), code + ' uses the old unified text');
    assert.ok(text.startsWith(code in notices.RETRYABLE ? '未执行，可以再试一次' : '已拒绝，不会重试'), code);
  }
});

// **Validates: Requirements 7.5, 7.6**
test('7.14 denial priority: NO_TOKEN > RESET > BUSY > PROBING > PENDING', async () => {
  const notices = require('../lib/notices');
  const S = 'playwright_me';
  const h = harness();
  await grantSite(h, S, 'https://example.com/', 's1');
  // Session s2 has a prompt open (consent pending).
  let release;
  const gate = new Promise((r) => { release = r; });
  h.answers.push(answerAfter(gate, '拒绝'));
  const pending = h.callTool(S, 'click', {}, { session: { id: 's2' }, token: Symbol('pending') });
  await tick();
  assert.equal(h.asks, 2);
  // Server busy: s1 call admitted without a result.
  const a = await pre(h, S, 'click', {}, { id: 's1' });
  assert.equal(a.decision.kind, 'allow');
  h.policy.probe.start(() => new Promise(() => {}));
  const aborted = new AbortController();
  aborted.abort();
  const reason = async (o) => (await pre(h, S, 'click', {}, { id: 's2', ...o })).decision.reason;
  assert.equal(await reason({ token: '', signal: aborted.signal }), notices.noticeText('NO_TOKEN'));
  assert.equal(await reason({ signal: aborted.signal }), notices.noticeText('RESET'));
  assert.equal(await reason({}), notices.noticeText('BUSY'));
  h.listeners['tools/result'](a.exec, { content: [{ type: 'text', text: 'ok' }] });
  assert.equal(await reason({}), notices.noticeText('PROBING'));
  h.policy.probe.reset();
  assert.equal(await reason({}), notices.noticeText('PENDING'));
  release();
  await pending;
});

// **Validates: Requirements 3.1, 3.2, 3.3, 3.9, 6.3**
test('7.14 consent prompt shape, same for script actions', async () => {
  const notices = require('../lib/notices');
  const h = harness();
  const names = ['click', ...SCRIPTS];
  for (const name of names) {
    await h.setSite('playwright_me', 'https://example.com:8443/a?b=1');
    h.answers.push('拒绝');
    await h.callTool('playwright_me', name, name === 'click' ? {} : { code: 'page => 1' }, { token: Symbol(name) });
  }
  assert.equal(h.questions.length, names.length);
  for (const [i, q] of h.questions.entries()) {
    assert.equal(q.question, notices.PROMPT.question('example.com'));
    assert.deepEqual(q.options, ['仅允许本次', '本对话允许', '拒绝'].map((label) => ({ label })));
    assert.ok(!('intent' in q), 'no intent field');
    assert.ok(q.detail.includes('全部路径') && q.detail.includes('运行脚本'), q.detail);
    assert.ok(q.detail.includes('browser_' + names[i]));
    assert.deepEqual(Object.keys(q).sort(), ['detail', 'id', 'options', 'question']);
  }
});

// **Validates: Requirements 2.4, 2.5, 2.9, 6.2, 8.1, 8.2, 8.3**
test('7.15 internal page.url() read: at most one MCP call, none for known sites', async () => {
  const U = 'https://example.com/';
  // success
  let h = harness();
  h.answers.push('仅允许本次');
  let r = await h.callTool('playwright_me', 'click');
  assert.equal(r.decision.kind, 'allow');
  assert.equal(h.executions, 1);
  assert.equal(h.questions[0].question, require('../lib/notices').PROMPT.question('example.com'));
  assert.match(h.executed[0].code, /^\/\*pwme:[0-9a-f]{32}\*\/page => page\.url\(\)$/);
  // failure
  h = harness({ mode: 'fail' });
  r = await h.callTool('playwright_me', 'click');
  assert.deepEqual(r.decision, require('../lib/notices').deny('NO_SITE'));
  assert.equal(h.executions, 1);
  assert.equal(h.asks, 0);
  // slower than 1500 ms (real timer inside the read)
  h = harness({ mode: 'hang' });
  r = await h.callTool('playwright_me', 'click');
  assert.equal(r.decision.kind, 'deny');
  assert.equal(h.executions, 1);
  assert.equal(h.asks, 0);
  // known site: no read at all
  h = harness({ answers: ['本对话允许'] });
  await h.setSite('playwright_me', U);
  r = await h.callTool('playwright_me', 'click');
  assert.equal(r.decision.kind, 'allow');
  assert.equal(h.executions, 0);
  // recheck with unknown site after a read: no second read
  h = harness();
  h.answers.push(async (req) => {
    await h.callTool('playwright_me', 'tabs', { action: 'list' }, { token: Symbol('clr'), result: { content: [{ type: 'text', text: '### Result\nNo open tabs.' }] } });
    return choose('本对话允许')(req);
  });
  r = await h.callTool('playwright_me', 'click');
  assert.deepEqual(r.decision, require('../lib/notices').deny('NO_SITE'));
  assert.equal(h.executions, 1, 'read once, no second read in recheck');
  // site unknown before the prompt is read exactly once even when answered normally
  h = harness({ answers: ['本对话允许'] });
  await h.callTool('intranet-edge', 'click');
  assert.equal(h.executions, 1);
});

// **Validates: Requirements 2.5, 2.8, 8.4**
test('7.15 missing tool or stale instance after remount gives NO_SITE without reading; get() takes one arg', async () => {
  const notices = require('../lib/notices');
  let h = harness({ noTool: true });
  let r = await h.callTool('intranet-edge', 'click');
  assert.deepEqual(r.decision, notices.deny('NO_SITE'));
  assert.equal(h.executions, 0);
  assert.equal(h.asks, 0);

  h = harness({ answers: ['本对话允许'] });
  await grantSite(h, 'playwright_me', 'https://example.com/');
  const old = h.tool;
  h.remount();
  h.tool = old; // host has not yet handed out a new extension tool
  const before = h.executions;
  r = await h.callTool('playwright_me', 'click');
  assert.deepEqual(r.decision, notices.deny('NO_SITE'));
  assert.equal(h.executions, before, 'no read through the old instance');
  h.remount(); // hands out a fresh instance
  h.answers.push('仅允许本次');
  r = await h.callTool('playwright_me', 'click');
  assert.equal(r.decision.kind, 'allow');
  assert.equal(h.executions, before + 1);
  assert.ok(h.getCalls.length > 0);
  assert.ok(h.getCalls.every((n) => n === 1), JSON.stringify(h.getCalls));
});

// **Validates: Requirements 2.4, 9.5, 9.6, 8.1**
test('7.15 internal marker code bypasses precheck and guard; model code with same text does not', async () => {
  const notices = require('../lib/notices');
  const h = harness();
  const sentinel = { kind: 'allow', sentinel: true };
  const seen = [];
  h.tool = {
    async execute(args) {
      h.executions++;
      const exec = {
        token: Symbol('inner'), name: 'mcp__playwright_me__browser_run_code_unsafe', arguments: { code: args.code },
        signal: new AbortController().signal, agent: { session: { id: 's1' } }, callId: 'inner',
      };
      const decision = await h.listeners['tools/pre-execute'](exec, async () => sentinel);
      seen.push({ code: args.code, decision, guard: h.guard(exec) });
      return { content: [{ type: 'text', text: '### Result\n"https://example.com/"' }] };
    },
  };
  h.answers.push('拒绝');
  const r = await h.callTool('playwright_me', 'click');
  assert.deepEqual(r.decision, notices.deny('DENIED'), 'internal read did not change busy or get blocked');
  assert.equal(seen.length, 1);
  assert.equal(seen[0].decision, sentinel);
  assert.equal(seen[0].guard, undefined);
  // Same text, marker no longer registered: ordinary model call on an ungranted site.
  const code = seen[0].code;
  await h.setSite('playwright_me', 'https://other.test/');
  h.answers.push('仅允许本次');
  const asks = h.asks;
  const m = await h.callTool('playwright_me', 'run_code_unsafe', { code }, { token: Symbol('model') });
  assert.equal(h.asks, asks + 1, 'model-issued call prompts');
  assert.equal(m.decision.kind, 'allow');
  assert.equal(m.guard, undefined);
  assert.equal(h.guard(m.exec), notices.noticeText('MISMATCH'), 'went through the guard (token consumed)');
  h.answers.push('拒绝');
  const d = await h.callTool('playwright_me', 'run_code_unsafe', { code }, { token: Symbol('model2') });
  assert.deepEqual(d.decision, notices.deny('DENIED'));
});

// **Validates: Requirements 8.5, 8.6**
test('7.15 injected clock: ask time is not charged, other time over 1500 ms is TIMEOUT', async () => {
  const notices = require('../lib/notices');
  const h = harness();
  await h.setSite('playwright_me', 'https://example.com/');
  h.answers.push((req) => { h.clock.advance(10000); return choose('本对话允许')(req); });
  let r = await h.callTool('playwright_me', 'click');
  assert.equal(r.decision.kind, 'allow');
  assert.equal(h.asks, 1);
  const slow = await h.callTool('playwright_me', 'click', {}, { next: async () => { h.clock.advance(1600); return { kind: 'allow' }; } });
  assert.deepEqual(slow.decision, notices.deny('TIMEOUT'));
  r = await h.callTool('playwright_me', 'click', {}, { next: async () => { h.clock.advance(1400); return { kind: 'allow' }; } });
  assert.equal(r.decision.kind, 'allow');
});

// **Validates: Requirements 4.7, 4.8, 4.9, 4.10, 10.1**
test('7.16 session id validation and grant reuse across session objects', async () => {
  const notices = require('../lib/notices');
  const h = harness();
  await h.setSite('playwright_me', 'https://example.com/');
  for (const o of [{ session: {} }, { session: { id: 5 } }, { session: { id: null } }, { session: { id: '' } }, { agent: {} }]) {
    const r = await h.callTool('playwright_me', 'click', {}, o);
    assert.deepEqual(r.decision, notices.deny('NO_SESSION'), JSON.stringify(o));
  }
  assert.equal(h.asks, 0);
  assert.equal(h.executions, 0);
  await grantSite(h, 'playwright_me', 'https://example.com/', 'sx');
  const asks = h.asks;
  const r = await h.callTool('playwright_me', 'click', {}, { session: { id: 'sx', extra: 1 }, token: Symbol('again') });
  assert.equal(r.decision.kind, 'allow');
  assert.equal(h.asks, asks, 'same id, new session object reuses grant');
});

// **Validates: Requirements 8.7, 8.8, 8.9, 10.2, 10.3**
test('7.16 remount or abort while prompt is open gives RESET and grants nothing', async () => {
  const notices = require('../lib/notices');
  for (const how of ['remount', 'abort']) {
    const h = harness();
    await h.setSite('playwright_me', 'https://example.com/');
    const ac = new AbortController();
    h.answers.push((req) => { if (how === 'remount') h.remount(); else ac.abort(); return choose('本对话允许')(req); });
    const r = await h.callTool('playwright_me', 'click', {}, { signal: ac.signal });
    assert.deepEqual(r.decision, notices.deny('RESET'), how);
    await h.setSite('playwright_me', 'https://example.com/');
    h.answers.push('拒绝');
    const asks = h.asks;
    const again = await h.callTool('playwright_me', 'click');
    assert.equal(h.asks, asks + 1, how + ': late answer granted nothing');
    assert.deepEqual(again.decision, notices.deny('DENIED'));
  }
});

// **Validates: Requirements 8.8, 8.9, 10.2, 10.4**
test('7.16 remount forgets grants; an old in-flight result releases busy but does not update the tracker', async () => {
  const h = harness();
  const S = 'playwright_me';
  await grantSite(h, S, 'https://example.com/');
  const a = await pre(h, S, 'click');
  assert.equal(a.decision.kind, 'allow');
  assert.equal(h.guard(a.exec), undefined);
  assert.equal((await pre(h, S, 'click')).decision.reason, require('../lib/notices').noticeText('BUSY'));
  h.remount();
  h.listeners['tools/result'](a.exec, { content: [{ type: 'text', text: '### Page\n- Page URL: https://other.test/\n' }] });
  // Tracker unchanged (unknown): the next call reads page.url() -> example.com, and asks again.
  h.url = 'https://example.com/';
  h.answers.push('拒绝');
  const before = h.executions;
  const r = await h.callTool(S, 'click');
  assert.equal(h.executions, before + 1, 'old result did not set Current_Site');
  assert.equal(h.asks, 2, 'previously granted site asks again after remount');
  assert.equal(h.questions.at(-1).question, require('../lib/notices').PROMPT.question('example.com'));
  assert.deepEqual(r.decision, require('../lib/notices').deny('DENIED'), 'busy was released (not BUSY)');
});

// **Validates: Requirements 1.9, 8.10, 9.1, 10.5**
test('7.16 host decision, busy release and non-browser tools', async () => {
  const S = 'intranet-edge';
  const notices = require('../lib/notices');
  const h = harness();
  await grantSite(h, S, 'https://example.com/');
  const hostDeny = { kind: 'deny', reason: 'host says no' };
  const asks = h.asks;
  const d = await pre(h, S, 'click', {}, { next: async () => hostDeny });
  assert.equal(d.decision, hostDeny, 'host decision returned unchanged');
  assert.equal(h.asks, asks);
  // Rejected precheck holds no busy and needs no result.
  h.answers.push('拒绝');
  await h.setSite(S, 'https://other.test/');
  assert.deepEqual((await pre(h, S, 'click')).decision, notices.deny('DENIED'));
  await h.setSite(S, 'https://example.com/');
  const a = await pre(h, S, 'click');
  assert.equal(a.decision.kind, 'allow');
  assert.equal(h.guard(a.exec), undefined);
  assert.equal((await pre(h, S, 'click')).decision.reason, notices.noticeText('BUSY'));
  // A failed result releases busy.
  h.listeners['tools/result'](a.exec, { isError: true, content: [{ type: 'text', text: 'Error: boom' }] });
  const b = await pre(h, S, 'click');
  assert.equal(b.decision.kind, 'allow');
  h.listeners['tools/result'](b.exec, undefined);
  assert.equal((await pre(h, S, 'click')).decision.kind, 'allow');
  // Non-browser tools go straight to next().
  const sentinel = { kind: 'allow', sentinel: true };
  for (const name of ['mcp__other__browser_click', 'mcp__playwright_me__other_click', 'web_search', undefined]) {
    const exec = { token: Symbol('x'), name, arguments: {}, signal: new AbortController().signal, agent: { session: { id: 's1' } } };
    const before = { asks: h.asks, executions: h.executions };
    assert.equal(await h.listeners['tools/pre-execute'](exec, async () => sentinel), sentinel, String(name));
    assert.equal(h.guard(exec), undefined);
    assert.deepEqual({ asks: h.asks, executions: h.executions }, before);
  }
});
