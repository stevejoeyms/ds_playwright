'use strict';
// Launch only an isolated test profile with the pinned stdio runtime.
const {spawn}=require('node:child_process');
const {createInterface}=require('node:readline');
const {Probe,inspector}=require('../lib/controls');
const assert=require('node:assert/strict');
// Only a fully completed run may exit successfully, even if a pending RPC
// loses its transport and Node has no remaining event-loop handles.
process.exitCode=1;
const child=spawn(process.execPath,[process.env.MCP_CLI,'--isolated','--headless','--browser','chrome'],{stdio:['pipe','pipe','inherit']});
const waiting=new Map();
createInterface({input:child.stdout}).on('line',line=>{
  const response=JSON.parse(line);
  waiting.get(response.id)?.(response);
  waiting.delete(response.id);
});
let id=0;
function rpc(method,params) {
  return new Promise(resolve=>{
    waiting.set(++id,resolve);
    child.stdin.write(JSON.stringify({jsonrpc:'2.0',id,method,params})+'\n');
  });
}
async function call(name,args){
  const result=await rpc('tools/call',{name:'browser_'+name,arguments:args});
  assert(!result.error && !result.result.isError,JSON.stringify(result).slice(0,250));
  return result.result;
}
let expired=false;
const timer=setTimeout(()=>{
  expired=true;
  console.error('MCP E2E timed out');
  child.kill();
},30000);
child.once('close', (code, signal) => {
  clearTimeout(timer);
  if (waiting.size) console.error('MCP exited during RPC', code, signal);
});
async function main(){
  await rpc('initialize',{protocolVersion:'2025-06-18',capabilities:{},clientInfo:{name:'isolated-test',version:'1'}});
  child.stdin.write('{"jsonrpc":"2.0","method":"notifications/initialized"}\n');
  const run=code=>call('run_code_unsafe',{code});
  await run("async page=>{await page.setContent('<title>Untouched</title><button>保存</button>')}");
  const probe=new Probe();
  const status=await probe.start(async code=>{
    const result=await run(code);
    console.log(result.content[0].text.slice(0,90));
    return result;
  });
  assert.equal(status,'passed');
  const tabs=await call('tabs',{action:'list'});
  assert.match(tabs.content[0].text,/Untouched/);
  assert.doesNotMatch(tabs.content[0].text,/DSH 连接测试/);
  await run(`async page=>{
    await page.route("**/*",r=>r.fulfill({contentType:'text/html; charset=utf-8',body:'<form method="post" action="https://other.invalid/submit"><button>保存</button><button>批量删除</button><button>发送</button></form><form method="get"><button>查询</button></form>'}));
    await page.goto("https://app.invalid/");
  }`);
  const snapshot=await call('snapshot',{});
  const target=JSON.stringify(snapshot).match(/button.*?ref=(e\d+)/)[1];
  const inspect=inspector({execute:({code})=>run(code)},{arguments:{target},signal:new AbortController().signal},'inspect');
  const metadata=await inspect();
  assert.equal(metadata.site,'other.invalid');
  assert.equal(metadata.origin,'app.invalid');
  assert.equal(metadata.effect,'write');
  const refs=[...JSON.stringify(snapshot).matchAll(/button[^\]]*?ref=(e\d+)/g)].map(match=>match[1]);
  assert.equal(refs.length,4);
  for (const [i,effect] of ['write','delete','send','read'].entries()) {
    const info=await inspector({execute:({code})=>run(code)},{arguments:{target:refs[i]},signal:new AbortController().signal},'inspect')();
    assert.equal(info.effect,effect);
  }
  console.log('PASS real MCP search, cleanup, cross-host form inspection');
}
main().then(()=>{if(!expired) process.exitCode=0;}).catch(e=>{console.error(e);process.exitCode=1;}).finally(()=>{clearTimeout(timer);child.kill();});
