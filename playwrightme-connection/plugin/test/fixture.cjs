'use strict';
// Isolated DSH only. No browser, customer data or network credentials.
const {install,remote}=require('../lib/policy');
exports.inject=['tools','userQuestions'];
exports.apply=async ctx=>{
  let prompts=0;
  install(ctx);
  await remote(ctx,async()=> 'idle');
  if (!process.env.TEST_DSH_WEB_UI) ctx.on('user-questions/request', async req=>{
    prompts++;
    const q=req.questions[0];
    return {answers:[{id:q.id,selected:[prompts===1?'本对话允许':'拒绝']}]};
  });
  let count=0;
  for (const name of ['snapshot','click','run_code_unsafe']) ctx.tools.register({
    name:'mcp__playwright_me__browser_'+name, description:'Synthetic test tool',
    parameters:{type:'object',properties:{target:{type:'string'}}},
    execute:async()=>{
      if(name==='run_code_unsafe'){
        const url=count>=2?'https://other.invalid':'https://first.invalid';
        return {content:[{type:'text',text:'### Result\n'+JSON.stringify({origin:url,target:url,effect:'write'})}]};
      }
      if(name==='click') count++;
      return {count,prompts};
    },
    output:{schema:{type:'object'},render:(_,result)=>[{type:'text',text:'result-'+result.count+'-'+result.prompts}]}
  });
};
