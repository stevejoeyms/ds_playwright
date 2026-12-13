'use strict';
const { Consent, Probe, classify, inspector }=require('./controls');
const { randomUUID }=require('node:crypto');
const { setTimeout: delay }=require('node:timers/promises');
const { join, dirname }=require('node:path');
const { pathToFileURL }=require('node:url');
const { createRequire }=require('node:module');

const names=/^mcp__(playwright_me|intranet-edge|intranet_edge)__browser_(.+)$/;
const extension='mcp__playwright_me__browser_run_code_unsafe';
const deny={kind:'deny',reason:'浏览器操作未获许可或目标已变化。请重新核对，禁止自动重试。'};
const descriptions={write:'增删改',delete:'删除或清空',send:'发送或发布',script:'执行脚本（可能访问其他站点和本机）',navigation:'可能改变数据的跳转',unknown:'副作用或目标无法确定的操作'};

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

async function ask(ctx,exec,info,ordinary) {
  const id=randomUUID();
  const intent={kind:'approval',approve:'仅允许本次',reject:'拒绝'};
  const choices=ordinary?[intent.approve,'本对话允许',intent.reject]:[intent.approve,intent.reject];
  const question={
    id,
    // DSH's fixed approval card requires exactly two choices.
    ...(ordinary?{}:{intent}),
    question:'允许在 '+info.site+' 执行'+descriptions[info.effect]+'吗？',
    detail:'当前站点 '+info.origin+'，工具 '+exec.name+
      (ordinary?'。本对话允许覆盖目标主机的全部路径、端口和账号。':'。本次单独确认，不授予后续权限。'),
    options:choices.map(label=>({label})),
  };
  const reply=await ctx.get('userQuestions').ask({agent:exec.agent,callId:exec.callId,signal:exec.signal,questions:[question]});
  if (!Array.isArray(reply?.answers) || reply.answers.length!==1) return;
  const [item]=reply.answers;
  if (item?.id===id && !item.custom && Array.isArray(item.selected) &&
      item.selected.length===1 && choices.includes(item.selected[0])) return item.selected[0];
}

function install(ctx) {
  const probe=new Probe();
  const permits=new Map();
  const admitted=new Map();
  const busy=new Map();
  let epoch=0;
  let oldTool;
  function reset(){
    epoch++;
    oldTool=ctx.tools.get(extension);
    probe.reset();
    permits.clear();
  }
  function test(){
    if (busy.has('playwright_me')) return Promise.resolve('busy');
    return probe.start(async(code,signal)=>{
      for (;;) {
        signal.throwIfAborted();
        const tool=ctx.tools.get(extension);
        if (tool && tool!==oldTool) return tool.execute({code},{signal});
        await delay(200,undefined,{signal});
      }
    });
  }
  ctx.on('tools/pre-execute',async (exec,next)=>{
    const parsed=names.exec(exec.name);
    if (!parsed) return next();
    const [,server,name]=parsed;
    const version=epoch;
    if (exec.token == null || busy.has(server) || (server==='playwright_me' && probe.pending)) return deny;
    busy.set(server,exec.token);
    try {
      const gate=await next();
      if (gate.kind!=='allow' && gate.kind!=='ask') return gate;
      const action=classify(name,exec.arguments);
      if (action!=='read') {
        const tool=ctx.tools.get('mcp__'+server+'__browser_run_code_unsafe',exec.agent);
        if (!tool || (server==='playwright_me' && tool===oldTool)) return deny;
        if (!permits.has(server)) permits.set(server,new Consent());
        const ok=await permits.get(server).authorize(exec.agent?.session,inspector(tool,exec,action),
          (info,ordinary)=>ask(ctx,exec,info,ordinary),exec.signal);
        if (!ok) return deny;
      }
      if (version!==epoch || exec.signal.aborted) return deny;
      admitted.set(exec.token,{version,name:exec.name,args:JSON.stringify(exec.arguments)});
      return gate;
    } catch { return deny; }
    finally {
      // A declined precheck may never dispatch a tool or emit tools/result.
      if (!admitted.has(exec.token) && busy.get(server)===exec.token) busy.delete(server);
    }
  });
  ctx.tools.guard(exec=>{
    if (!names.test(exec.name)) return;
    const permit=admitted.get(exec.token);
    admitted.delete(exec.token);
    if (!permit || permit.version!==epoch || permit.name!==exec.name || permit.args!==JSON.stringify(exec.arguments)) return deny.reason;
  });
  ctx.on('tools/result',exec=>{
    admitted.delete(exec.token);
    const server=names.exec(exec.name)?.[1];
    if (server && busy.get(server)===exec.token) busy.delete(server);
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
module.exports={install,remote,ownerOf,isOwner};
