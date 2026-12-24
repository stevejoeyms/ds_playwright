'use strict';
const { Consent, Probe, readResult, classify }=require('./controls');
const { SiteTracker, normalizeSite }=require('./site');
const notices=require('./notices');
const { randomBytes, randomUUID }=require('node:crypto');
const { performance }=require('node:perf_hooks');
const { setTimeout: delay }=require('node:timers/promises');
const { join, dirname }=require('node:path');
const { pathToFileURL }=require('node:url');
const { createRequire }=require('node:module');

const names=/^mcp__(playwright_me|intranet-edge|intranet_edge)__browser_(.+)$/;
const extension='mcp__playwright_me__browser_run_code_unsafe';
const BUDGET_MS=1500;
const READ_TIMEOUT_MS=1500;

let warnedMissingPrincipal=false;
// DSH 0.3 exposes the caller as invocation.peer.principal; older hosts put it on invocation.
function ownerOf(invocation){
  if (!invocation || typeof invocation!=='object') return undefined;
  if (invocation.peer && typeof invocation.peer==='object' && 'principal' in invocation.peer) {
    return invocation.peer.principal;
  }
  if ('principal' in invocation) return invocation.principal;
  if (!warnedMissingPrincipal) {
    warnedMissingPrincipal=true;
    console.warn('[playwrightme-connection] check invocation is missing caller principal');
  }
  return undefined;
}
function isOwner(invocation){
  return ownerOf(invocation)?.kind==='owner';
}

/** `/*pwme:<32 hex>*\/` prefix identifying a plugin-internal run_code_unsafe call. */
function marker(){
  return '/*pwme:'+randomBytes(16).toString('hex')+'*/';
}

/**
 * Precheck time budget over an injectable clock. Time spent while paused
 * (only during userQuestions.ask, see V5: next() is counted) is not charged.
 */
function createBudget(now=()=>performance.now(),total=BUDGET_MS){
  let started=null;
  let pausedAt=null;
  let paused=0;
  const spent=()=>{
    if (started===null) return 0;
    const end=pausedAt===null?now():pausedAt;
    return end-started-paused;
  };
  return {
    start(){ if (started===null) started=now(); return this; },
    pause(){ if (started!==null && pausedAt===null) pausedAt=now(); },
    resume(){ if (pausedAt!==null) { paused+=now()-pausedAt; pausedAt=null; } },
    remaining(){ return Math.max(0,total-spent()); },
    expired(){ return spent()>=total; },
  };
}

function install(ctx,{now}={}) {
  const clock=typeof now==='function'?now:()=>performance.now();
  const tracker=new SiteTracker();
  const consent=new Consent();
  const probe=new Probe();
  /** @type {Set<string>} full code strings of registered internal calls */
  const internal=new Set();
  /** @type {Map<unknown,{epoch:number,server:string,name:string,args:string}>} */
  const admitted=new Map();
  /** @type {Map<unknown,{epoch:number,server:string,action:string}>} */
  const running=new Map();
  /** @type {Map<string,unknown>} */
  const busy=new Map();
  let epoch=0;
  let oldTool;
  const budget=()=>createBudget(clock,BUDGET_MS);

  /** Runs `code` through the server's run_code_unsafe tool as a registered internal call. */
  async function runInternal(tool,code,signal){
    internal.add(code);
    try { return await tool.execute({code},{signal}); }
    finally { internal.delete(code); }
  }

  /** Reads the active tab URL once. Returns {site} or {fail:'NO_SITE'|'TIMEOUT'}. */
  async function internalRead(server,b,execSignal){
    if (b.expired()) return {fail:'TIMEOUT'};
    const tool=ctx.tools.get('mcp__'+server+'__browser_run_code_unsafe');
    if (!tool || (server==='playwright_me' && tool===oldTool)) return {fail:'NO_SITE'};
    const remaining=b.remaining();
    const limited=remaining<READ_TIMEOUT_MS;
    const timeout=AbortSignal.timeout(Math.max(0,Math.floor(Math.min(READ_TIMEOUT_MS,remaining))));
    const signal=execSignal?AbortSignal.any([execSignal,timeout]):timeout;
    const budgetFail=()=>(b.expired() || (timeout.aborted && limited))?{fail:'TIMEOUT'}:{fail:'NO_SITE'};
    let url;
    try {
      const result=await runInternal(tool,marker()+'page => page.url()',signal);
      if (signal.aborted) return budgetFail();
      url=readResult(result);
    } catch {
      return budgetFail();
    }
    const site=normalizeSite(url);
    if (site===null) return {fail:'NO_SITE'};
    tracker.set(server,site);
    return {site};
  }

  function isInternal(exec){
    const code=exec?.arguments?.code;
    return /__browser_run_code_unsafe$/.test(exec?.name || '') && typeof code==='string' && internal.has(code);
  }

  function reset(){
    epoch++;
    oldTool=ctx.tools.get(extension);
    probe.reset();
    consent.reset();
    tracker.reset();
    internal.clear();
    // busy and running are kept: results of old calls only release busy (req 2.8).
  }

  function test(){
    if (busy.has('playwright_me')) return Promise.resolve('busy');
    return probe.start(async(code,signal)=>{
      for (;;) {
        signal.throwIfAborted();
        const tool=ctx.tools.get(extension);
        if (tool && tool!==oldTool) return runInternal(tool,marker()+code,signal);
        await delay(200,undefined,{signal});
      }
    });
  }

  /** Shows one Consent_Prompt. Returns the chosen label, or undefined for any invalid reply. */
  async function ask(exec,site,b){
    b.pause();
    try {
      const id=randomUUID();
      const reply=await ctx.get('userQuestions').ask({
        agent:exec.agent,callId:exec.callId,signal:exec.signal,
        questions:[{id,question:notices.PROMPT.question(site),detail:notices.PROMPT.detail(exec.name),
          options:notices.PROMPT.options.map(label=>({label}))}],
      });
      if (!Array.isArray(reply?.answers) || reply.answers.length!==1) return;
      const [item]=reply.answers;
      if (item?.id===id && !item.custom && Array.isArray(item.selected) &&
          item.selected.length===1 && notices.PROMPT.options.includes(item.selected[0])) return item.selected[0];
    } finally {
      b.resume();
    }
  }

  ctx.on('tools/pre-execute',async (exec,next)=>{
    const match=names.exec(exec?.name || '');
    if (!match || isInternal(exec)) return next();
    const server=match[1];
    const action=match[2];
    const entry=epoch;
    const b=budget();
    let code;
    let site=null;
    const fail=c=>{ code=c; return notices.deny(c); };
    const stale=()=>epoch!==entry || exec.signal?.aborted===true;
    // Checkpoint after every await; returns a denial code or undefined.
    const checkpoint=()=>stale()?'RESET':b.expired()?'TIMEOUT':undefined;
    try {
      if (exec.token==null || exec.token==='') return fail('NO_TOKEN');
      if (stale()) return fail('RESET');
      if (busy.has(server)) return fail('BUSY');
      if (server==='playwright_me' && probe.pending) return fail('PROBING');
      const kind=classify(action,exec.arguments);
      if (kind==='invalid') return fail('NOT_A_SITE');

      b.start();
      const gate=await next();
      if (gate?.kind!=='allow' && gate?.kind!=='ask') return gate;
      let c=checkpoint();
      if (c) return fail(c);

      if (kind==='site') {
        const sessionId=exec.agent?.session?.id;
        if (typeof sessionId!=='string' || sessionId==='') return fail('NO_SESSION');
        if (consent.pending.has(sessionId)) return fail('PENDING');
        site=tracker.get(server);
        let readDone=false;
        if (site===null) {
          readDone=true;
          const r=await internalRead(server,b,exec.signal);
          c=checkpoint();
          if (c) return fail(c);
          if (r.fail) return fail(r.fail);
          site=r.site;
        }
        const decision=await consent.authorize({
          server,sessionId,site,signal:exec.signal,
          ask:shown=>ask(exec,shown,b),
          recheck:async()=>{
            const now=tracker.get(server);
            if (now) return now;
            if (readDone) return {fail:'NO_SITE'};
            readDone=true;
            const r=await internalRead(server,b,exec.signal);
            return r.site ?? r;
          },
        });
        c=checkpoint();
        if (c) return fail(c);
        if (!decision.allow) return fail(decision.reason);
      }

      // Admission point: synchronous, so two concurrent prechecks cannot both admit.
      if (stale()) return fail('RESET');
      if (busy.has(server)) return fail('BUSY');
      if (b.expired()) return fail('TIMEOUT');
      const token=exec.token;
      busy.set(server,token);
      admitted.set(token,{epoch,server,name:exec.name,args:JSON.stringify(exec.arguments),action});
      // Cancelled after admission but before guard: release busy (req 8).
      exec.signal?.addEventListener?.('abort',()=>{
        if (!admitted.has(token)) return;
        admitted.delete(token);
        if (busy.get(server)===token) busy.delete(server);
      },{once:true});
      return gate;
    } catch(error) {
      ctx.logger?.info?.('playwrightme: precheck error '+(error?.constructor?.name || typeof error));
      return fail(stale()?'RESET':'INVALID_ANSWER');
    } finally {
      if (code) ctx.logger?.info?.(notices.logLine(code,server,exec.name,site));
    }
  });

  // Admission_Guard: consumes admitted[token] exactly once, writes running[token].
  ctx.tools.guard(exec=>{
    const match=names.exec(exec?.name || '');
    if (!match) return;
    if (isInternal(exec)) { internal.delete(exec.arguments.code); return; }
    const token=exec.token;
    const permit=admitted.get(token);
    admitted.delete(token);
    const deny=(c,server)=>{
      if (server && busy.get(server)===token) busy.delete(server);
      ctx.logger?.info?.(notices.logLine(c,match[1],exec.name,null));
      return notices.noticeText(c);
    };
    if (!permit) return deny('MISMATCH',match[1]);
    if (permit.name!==exec.name || permit.args!==JSON.stringify(exec.arguments)) return deny('MISMATCH',permit.server);
    if (permit.epoch!==epoch) return deny('RESET',permit.server);
    running.set(token,{epoch:permit.epoch,server:permit.server,action:permit.action});
  });

  /** First candidate that is an object carrying a `content` array (V1), else undefined. */
  function resultOf(exec,payload){
    for (const v of [payload,exec?.result,exec?.output]) {
      if (v && typeof v==='object' && Array.isArray(v.content)) return v;
    }
  }

  ctx.on('tools/result',(exec,payload)=>{
    const token=exec?.token;
    const rec=running.get(token);
    if (rec && rec.epoch===epoch) {
      const result=resultOf(exec,payload);
      if (result) tracker.observe(rec.server,rec.action,result);
      else tracker.set(rec.server,null); // V1 fallback: Current_Site unknown after each result.
    }
    running.delete(token);
    admitted.delete(token);
    const server=rec?.server ?? names.exec(exec?.name || '')?.[1];
    if (server && busy.get(server)===token) busy.delete(server);
  });

  return {probe,test,reset};
}

async function remote(ctx,handler) {
  const root=process.env.DSH_INSTALL_DIR || join(process.resourcesPath || join(dirname(process.execPath),'resources'),'app.asar','dsh');
  const sdk=createRequire(join(root,'package.json')).resolve('@deepseek-ai/dsh-typert-protocol');
  const {TypertRemoteService,Remote}=await import(pathToFileURL(sdk).href);
  const initializers=[];
  class ConnectionCheck extends TypertRemoteService {
    constructor(context) {
      super(context,'playwrightmeCheck',{namespace:'playwrightme'});
      for (const init of initializers) init.call(this);
    }
    async check(browser,mode,signal) {
      if (!isOwner(this.ctx.invocation) || signal?.aborted ||
        !['chrome','msedge'].includes(browser) || !['manual','saved','status'].includes(mode)) return {status:'unavailable'};
      return {status:await handler(browser,mode)};
    }
  }
  Remote(ConnectionCheck.prototype.check,{kind:'method',name:'check',static:false,private:false,addInitializer:init=>initializers.push(init)});
  await ctx.plugin(ConnectionCheck).await();
}
module.exports={install,remote,ownerOf,isOwner,_internal:{createBudget,marker,names,extension,BUDGET_MS}};
