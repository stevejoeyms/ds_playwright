'use strict';
const { randomBytes } = require('node:crypto');
const { normalizeSite, isSite } = require('./site');

// Only this static program and a host-generated hex value enter the MCP VM.
async function search(page, marker) {
  const tab = await page.context().newPage();
  try {
    if (tab.url() !== 'about:blank') return 'restricted';
    tab.setDefaultTimeout(3500);
    await tab.setContent('<title>DSH 连接测试</title><input type="search"><button onclick="document.querySelector(\'output\').textContent=document.querySelector(\'input\').value">搜索</button><output></output>');
    await tab.getByRole('searchbox').fill(marker);
    await tab.getByRole('button').click();
    return 'found-' + await tab.locator('output').textContent();
  } catch {
    return 'restricted';
  } finally {
    try { await tab.close(); } catch { return 'cleanup'; }
  }
}

function readResult(value) {
  for (const part of value?.content || []) {
    const match = part.text?.match(/^### Result\r?\n([^\r\n]+)/m);
    if (match) return JSON.parse(match[1]);
  }
}

class Probe {
  constructor(timeout=20000) { this.timeout=timeout; this.reset(); }
  reset() {
    this.controller?.abort('stale');
    this.controller=null;
    this.pending=null;
    this.status='idle';
  }
  start(call) {
    if (this.pending) return this.pending;
    const controller=this.controller=new AbortController();
    const {signal}=controller;
    const marker=randomBytes(16).toString('hex');
    this.status='running';
    const timer=setTimeout(()=>controller.abort('timeout'),this.timeout);
    const aborted=new Promise(resolve=>signal.addEventListener('abort',()=>resolve(signal.reason),{once:true}));
    const perform=async()=>{
      try {
        const code='page => ('+search.toString()+')(page,"'+marker+'")';
        const result=readResult(await call(code,signal));
        if (result==='found-'+marker) return 'passed';
        return ['cleanup','restricted'].includes(result)?result:'incomplete';
      } catch(error) {
        if (/invalid token|token (?:rejected|mismatch)|unauthorized/i.test(error.message)) return 'credentials';
        if (/extension|connect/i.test(error.message)) return 'extension';
        return 'incomplete';
      }
    };
    this.pending=Promise.race([aborted,perform()]).then(status=>{
      clearTimeout(timer);
      if (controller!==this.controller) return 'stale';
      this.pending=null;
      this.status=status;
      return status;
    });
    return this.pending;
  }
}

const ALLOW_ONCE = '仅允许本次';
const ALLOW_CONVERSATION = '本对话允许';
const REFUSE = '拒绝';

// Site-scoped grant store. sessionId is compared as the raw string.
// One_Shot_Approval is never stored: it is only the allow result of one authorize call.
class Consent {
  constructor() { this.reset(); }
  reset() {
    this.grants = new Map();
    this.pending = new Set();
    this.generation = {};
  }
  has(server, sessionId, site) {
    return this.grants.get(server)?.get(sessionId)?.has(site) === true;
  }
  grant(server, sessionId, site) {
    if (!isSite(site)) throw new Error('playwrightme: refusing to grant a non-site key');
    let sessions = this.grants.get(server);
    if (!sessions) this.grants.set(server, sessions = new Map());
    let sites = sessions.get(sessionId);
    if (!sites) sessions.set(sessionId, sites = new Set());
    sites.add(site);
  }
  async authorize({ server, sessionId, site, ask, recheck, signal }) {
    if (this.has(server, sessionId, site)) return { allow: true };
    if (this.pending.has(sessionId)) return { allow: false, reason: 'PENDING' };
    this.pending.add(sessionId);
    const generation = this.generation;
    const stale = () => generation !== this.generation || signal?.aborted === true;
    try {
      let choice;
      try { choice = await ask(site); } catch { choice = undefined; }
      if (stale()) return { allow: false, reason: 'RESET' };
      if (choice === REFUSE) return { allow: false, reason: 'DENIED' };
      if (choice !== ALLOW_ONCE && choice !== ALLOW_CONVERSATION) return { allow: false, reason: 'INVALID_ANSWER' };
      let after;
      try { after = await recheck(); } catch { after = { fail: 'NO_SITE' }; }
      if (after && typeof after === 'object') {
        return { allow: false, reason: after.fail === 'TIMEOUT' ? 'TIMEOUT' : 'NO_SITE' };
      }
      if (after !== site) return { allow: false, reason: 'SITE_CHANGED' };
      if (stale()) return { allow: false, reason: 'RESET' };
      if (choice === ALLOW_CONVERSATION) this.grant(server, sessionId, site);
      return { allow: true };
    } finally {
      if (generation === this.generation) this.pending.delete(sessionId);
    }
  }
}

const READ_ACTIONS = ['snapshot','find','wait_for','take_screenshot','console_messages',
  'network_requests','resize','hover','navigate_back','navigate_forward'];
const READ_TAB_ACTIONS = ['list','select','new'];

/** Pure, zero MCP calls. Returns 'read' | 'site' | 'invalid'. */
function classify(name, args) {
  if (name === 'navigate') return normalizeSite(args?.url) !== null ? 'read' : 'invalid';
  if (name === 'tabs') return READ_TAB_ACTIONS.includes(args?.action) ? 'read' : 'site';
  if (READ_ACTIONS.includes(name)) return 'read';
  return 'site';
}

module.exports = { Probe, Consent, classify, READ_ACTIONS, search, readResult };
