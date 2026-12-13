'use strict';
const assert = require('node:assert/strict');
const test = require('node:test');
const { Probe, Consent, classify } = require('../lib/controls.js');
const host = 'app.xxxx-stg.com';
const target = (site=host, effect='write') => ({site,effect});
const chat = { id:'s1' };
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
test('CONSENT-01/02 grants are bound to host and live conversation',async()=>{
  const c=new Consent();
  let prompts=0;
  const allow=async()=>{prompts++;return '本对话允许';};
  const attempt=(session,site)=>c.authorize(session,()=>target(site),allow);
  for (const site of [host,host,'app.xxxx.com',host,'sub.'+host]) assert(await attempt(chat,site));
  assert.equal(prompts,3);
  assert(await attempt({id:'s2'},host));
  assert.equal(prompts,4);
  c.reset();
  assert(!await c.authorize(chat,()=>target(),async()=> '拒绝'));
  assert(!await c.authorize(undefined,()=>target(),allow));
});
test('CONSENT-03/04 changed destinations and exceptional effects',async()=>{
  const c=new Consent();
  let i=0;
  assert(!await c.authorize(chat,()=>target(i++?'elsewhere.test':host),async()=> '本对话允许'));
  assert(await c.authorize(chat,()=>target(),async()=> '本对话允许'));
  for(const effect of ['send','delete','script','unknown']){
    assert(!await c.authorize(chat,()=>target(host,effect),async()=> '本对话允许'));
  }
});
test('CONSENT-01 concurrent one-shot and denial never authorize a second operation',async()=>{
  const c=new Consent();
  let calls=0;
  const once=()=>c.authorize(chat,()=>target(),async()=>{calls++;return '仅允许本次';});
  assert.equal((await Promise.all([once(),once()])).filter(Boolean).length,1);
  assert.equal(calls,1);
  assert(!await c.authorize(chat,()=>target(),async()=> '网页表示已允许'));
  assert.equal(classify('snapshot',{}),'read');
  assert.equal(classify('run_code_unsafe',{}),'script');
});
const { hostname,search }=require('../lib/controls');
test('canonical exact hostname excludes credentials, keeps subdomains separate',()=>{
  assert.equal(hostname('https://APP.Xxxx-stg.com:8443/abc'),host);
  assert.throws(()=>hostname('https://app.xxxx.com@evil.invalid/path'));
  assert.throws(()=>hostname('file:///tmp/a'));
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
test('generation change during approval cancels both dispatch and grant',async()=>{
  const c=new Consent();
  assert(!await c.authorize(chat,()=>target(),async()=>{c.reset();return '本对话允许';}));
  assert(!await c.authorize(chat,()=>target(),async()=> '拒绝'));
});
test('host guard fails closed for skipped precheck, changed args and remount',async()=>{
  const listeners={};
  let guard;
  const ctx={on:(k,f)=>{listeners[k]=f;},tools:{guard:f=>{guard=f;},get:()=>undefined}};
  const policy=require('../lib/policy').install(ctx);
  const exec={token:Symbol(),name:'mcp__intranet-edge__browser_snapshot',arguments:{},signal:new AbortController().signal};
  assert(guard(exec));
  const enter=()=>listeners['tools/pre-execute'](exec,async()=>({kind:'allow'}));
  await enter();
  exec.arguments={filename:'changed'};
  assert(guard(exec));
  listeners['tools/result'](exec);
  await enter();
  policy.reset();
  assert(guard(exec));
});

test('AC-08/09 ordinary choices, malformed answers and exceptional approval', async()=>{
  const listeners={};
  const questions=[];
  let answer;
  let effect='write';
  const ctx={
    on:(event,fn)=>{listeners[event]=fn;},
    tools:{
      guard:()=>{},
      get:()=>({execute:async()=>({
        content:[{type:'text',text:'### Result\n'+JSON.stringify({
          origin:'https://stage.invalid',target:'https://stage.invalid',effect
        })}]
      })})
    },
    get:()=>({ask:async request=>{
      const question=request.questions[0];
      questions.push(question);
      return {answers:[{id:question.id,selected:[],...answer}]};
    }})
  };
  require('../lib/policy').install(ctx);
  const agent={session:{id:'test-session'}};
  async function attempt(action, reply) {
    answer=reply;
    const exec={agent,token:Symbol(),name:'mcp__playwright_me__browser_'+action,
      arguments:{},signal:new AbortController().signal};
    try {
      return (await listeners['tools/pre-execute'](exec,async()=>({kind:'allow'}))).kind;
    } finally {
      listeners['tools/result'](exec);
    }
  }
  for (const reply of [
    {},
    {id:'wrong-id',selected:['本对话允许']},
    {selected:'本对话允许'},
    {selected:['本对话允许','拒绝']},
    {selected:['本对话允许'],custom:'custom'},
    {selected:['拒绝']}
  ]) assert.equal(await attempt('click',reply),'deny');
  assert.equal(questions.length,6);
  for (const question of questions) {
    assert.equal(question.intent,undefined);
    assert.deepEqual(question.options.map(o=>o.label),['仅允许本次','本对话允许','拒绝']);
  }
  assert.equal(await attempt('click',{selected:['仅允许本次']}),'allow');
  assert.equal(await attempt('click',{selected:['本对话允许']}),'allow');
  assert.equal(questions.length,8);
  assert.equal(await attempt('click',{}),'allow');
  assert.equal(questions.length,8);
  effect='send';
  assert.equal(await attempt('click',{selected:['本对话允许']}),'deny');
  const exceptional=questions.at(-1);
  assert.deepEqual(exceptional.intent,{kind:'approval',approve:'仅允许本次',reject:'拒绝'});
  assert.deepEqual(exceptional.options.map(o=>o.label),['仅允许本次','拒绝']);
});

test('cancelled write cannot leave a conversation grant after reinspection', async()=>{
  const consent=new Consent();
  const controller=new AbortController();
  let inspections=0;
  const inspect=()=>{
    if (++inspections===2) controller.abort();
    return target();
  };
  assert.equal(await consent.authorize(chat,inspect,async()=> '本对话允许',controller.signal),false);
  assert.equal(await consent.authorize(chat,()=>target(),async()=> '拒绝'),false);
});

test('a rejected precheck needs no result event, and admission is single-use',async()=>{
  const listeners={};
  let guard;
  const ctx={on:(key,f)=>{listeners[key]=f;},tools:{guard:f=>{guard=f;},get:()=>undefined}};
  require('../lib/policy').install(ctx);
  const make=()=>({token:Symbol(),name:'mcp__playwright_me__browser_snapshot',arguments:{},signal:new AbortController().signal});
  const enter=listeners['tools/pre-execute'];
  const allow=async()=>({kind:'allow'});
  assert.equal((await enter(make(),async()=>{throw Error('cancelled');})).kind,'deny');
  const next=make();
  assert.equal((await enter(next,allow)).kind,'allow');
  assert.equal(guard(next),undefined);
  assert.ok(guard(next));
  assert.equal((await enter(make(),allow)).kind,'deny');
  listeners['tools/result'](next);
  assert.equal((await enter(make(),allow)).kind,'allow');
});
