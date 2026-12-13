'use strict';
const { randomBytes } = require('node:crypto');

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

class Consent {
  constructor() { this.reset(); }
  reset() {
    this.grants=new WeakMap();
    this.pending=new WeakMap();
  }
  async authorize(session,inspect,ask,signal) {
    if (!session?.id || signal?.aborted) return false;
    const generation=this.grants;
    const before=await inspect();
    if (!before?.site || generation!==this.grants || signal?.aborted) return false;
    const {site,effect}=before;
    const ordinary=effect==='write';
    let allowed=this.grants.get(session);
    if (!allowed) this.grants.set(session,allowed=new Set());
    const fresh=async()=>{
      const after=await inspect();
      return !signal?.aborted && generation===this.grants && after?.site===site && after.effect===effect &&
        after.origin===before.origin && after.identity===before.identity;
    };
    if (effect==='read' || (ordinary && allowed.has(site))) return fresh();
    if (this.pending.has(session)) return false;
    const pending=this.pending;
    pending.set(session,true);
    try {
      const choice=await ask(before,ordinary);
      if (choice!=='仅允许本次' && !(ordinary && choice==='本对话允许')) return false;
      if (!await fresh() || signal?.aborted) return false;
      if (choice==='本对话允许') allowed.add(site);
      return true;
    } finally { pending.delete(session); }
  }
}

function classify(name,args) {
  if (['snapshot','find','wait_for','console_messages','network_requests','resize','hover','take_screenshot'].includes(name)) return 'read';
  if (name==='tabs' && ['list','select','new'].includes(args.action)) return 'read';
  if (['navigate_back','navigate_forward'].includes(name)) return 'read';
  if (name==='navigate' && /^https?:\/\//i.test(args.url)) {
    return /delete|remove|logout|confirm|send|submit|update|取消|删除/i.test(args.url)?'navigation':'read';
  }
  if (['evaluate','run_code_unsafe','run_code'].includes(name)) return 'script';
  if (['type','click','select_option','press_key','fill_form'].includes(name)) return 'inspect';
  return 'unknown';
}

// The page cannot select a permission. Only navigation metadata and a coarse
// action type are returned. No form values or customer text enter the prompt.
async function inspectPage(page,ref,action) {
  const origin=page.url();
  let target=origin;
  let effect=action;
  if (action==='inspect') {
    if (!ref) effect='unknown';
    else {
      const el=page.locator('aria-ref='+ref);
      const info=await el.evaluate(node=>{
        const form=node.form;
        const override=node.hasAttribute('formaction');
        const url=override?node.formAction:form?.action || node.closest('a')?.href;
        const label=(node.getAttribute('aria-label') || node.textContent || '').trim();
        let effect='unknown';
        if (/删除|清空|销毁|移除|delete|purge|remove/i.test(label+' '+(url||''))) effect='delete';
        else if (/发送|发布|通知|外发|send|publish|notify/i.test(label+' '+(url||''))) effect='send';
        else if (node.type==='search' && !form?.hasAttribute('oninput') && !node.hasAttribute('oninput') && !node.hasAttribute('onchange') && (!form || form.method==='get')) effect='read';
        else if (/^(搜索|查询|筛选|search|filter)$/i.test(label) && form?.method==='get' && !node.hasAttribute('formmethod')) effect='read';
        else if (/导出|上传|下载|upload|export|download/i.test(label)) effect='unknown';
        else if (/保存|创建|新增|修改|编辑|更新|save|create|edit|update/i.test(label) || (form?.method==='post' && ['INPUT','SELECT','TEXTAREA'].includes(node.tagName))) effect='write';
        return {url,effect,identity:node.tagName+':'+node.type};
      },undefined,{timeout:2000});
      target=info.url || origin;
      effect=info.effect;
      return {origin,target,effect,identity:info.identity};
    }
  }
  return {origin,target,effect};
}

function hostname(value) {
  const url=new URL(value);
  if (!['http:','https:'].includes(url.protocol) || url.username || url.password) throw Error('unknown host');
  return url.hostname.toLowerCase();
}

function inspector(tool,exec,action) {
  const ref=exec.arguments.target;
  const safe=typeof ref==='string' && /^(f\d+)?e\d+$/.test(ref)?ref:null;
  const code='page => ('+inspectPage.toString()+')(page,'+JSON.stringify(safe)+',"'+action+'")';
  return async()=>{
    const signal=AbortSignal.any([exec.signal,AbortSignal.timeout(6000)]);
    const result=readResult(await tool.execute({code},{signal}));
    const site=hostname(action==='navigation'?exec.arguments.url:result.target);
    if (result.effect==='read' && (site!==hostname(result.origin) || action!=='inspect')) result.effect='unknown';
    return {site,origin:hostname(result.origin),identity:JSON.stringify([result.origin,result.target,result.identity]),effect:result.effect};
  };
}

module.exports={Probe,Consent,classify,inspector,hostname,search};
