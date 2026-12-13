'use strict';
const assert=require('node:assert');
const fs=require('node:fs');
const os=require('node:os');
const { join }=require('node:path');
const { isOwner, remote }=require('../lib/policy');

async function main() {
  const warnings=[];
  const origWarn=console.warn;
  console.warn=(...args)=>warnings.push(args.join(' '));
  try {
    const cases=[
      [{peer:{principal:{kind:'owner'}}},true,'peer.principal owner is admitted'],
      [{principal:{kind:'owner'}},true,'legacy top-level principal still admitted'],
      [{peer:{principal:{kind:'member'}}},false,'member is rejected'],
      [{peer:{principal:{kind:'owner'}},principal:{kind:'member'}},true,'peer.principal wins over stale field'],
      [{peer:{principal:{}},principal:{kind:'owner'}},false,'malformed peer.principal rejects despite legacy owner'],
      [{peer:{principal:null},principal:{kind:'owner'}},false,'null peer.principal rejects despite legacy owner'],
      [{},false,'missing invocation principal denies'],
      [undefined,false,'undefined invocation denies'],
    ];
    for (const [invocation,want,label] of cases) assert.strictEqual(isOwner(invocation),want,label);
    assert.strictEqual(isOwner({foo:'bar'}),false,'second missing-principal invocation denies');
    assert.strictEqual(warnings.length,1,'missing principal warns at most once');
    assert.doesNotMatch(warnings[0],/tok-|secret|password/i,'warning does not leak secrets');
  } finally {
    console.warn=origWarn;
  }

  // Verify remote() check guard invokes handler 0 times on unauthorized/aborted/invalid calls.
  const stubDir=fs.mkdtempSync(join(os.tmpdir(),'pw-guard-'));
  const prevInstallDir=process.env.DSH_INSTALL_DIR;
  try {
    const pkgDir=join(stubDir,'node_modules','@deepseek-ai','dsh-typert-protocol');
    fs.mkdirSync(pkgDir,{recursive:true});
    fs.writeFileSync(join(stubDir,'package.json'),'{"name":"stub","version":"0.0.0"}');
    fs.writeFileSync(join(pkgDir,'package.json'),'{"name":"@deepseek-ai/dsh-typert-protocol","main":"./index.js"}');
    fs.writeFileSync(join(pkgDir,'index.js'),`
      class TypertRemoteService { constructor(ctx){ this.ctx=ctx; } }
      function Remote(){}
      module.exports={ TypertRemoteService, Remote };
    `);
    process.env.DSH_INSTALL_DIR=stubDir;

    let ServiceClass;
    const fakeCtx={ plugin(Cls){ ServiceClass=Cls; return { await: async()=>{} }; } };
    let handlerCalls=0;
    await remote(fakeCtx, async ()=>{ handlerCalls++; return 'passed'; });

    const ac=new AbortController();
    ac.abort();
    const denied=[
      [{peer:{principal:{kind:'member'}}}, 'msedge', 'manual', undefined, 'member rejected'],
      [{peer:{principal:{}}}, 'msedge', 'manual', undefined, 'malformed peer.principal rejected'],
      [{peer:{principal:{kind:'owner'}}}, 'msedge', 'manual', ac.signal, 'aborted signal rejected'],
      [{peer:{principal:{kind:'owner'}}}, 'firefox', 'manual', undefined, 'invalid browser rejected'],
      [{peer:{principal:{kind:'owner'}}}, 'msedge', 'auto', undefined, 'invalid mode rejected'],
    ];
    for (const [invocation, browser, mode, signal, label] of denied) {
      const svc=new ServiceClass({ invocation });
      assert.deepStrictEqual(await svc.check(browser, mode, signal), { status: 'unavailable' }, label);
    }
    assert.strictEqual(handlerCalls, 0, 'rejected check calls must not invoke handler');

    const okSvc=new ServiceClass({ invocation: { peer: { principal: { kind: 'owner' } } } });
    assert.deepStrictEqual(await okSvc.check('msedge', 'manual'), { status: 'passed' }, 'owner check invokes handler');
    assert.strictEqual(handlerCalls, 1, 'owner check invoked handler once');
  } finally {
    if (prevInstallDir===undefined) delete process.env.DSH_INSTALL_DIR;
    else process.env.DSH_INSTALL_DIR=prevInstallDir;
    fs.rmSync(stubDir,{recursive:true,force:true});
  }

  console.log('GUARD PASS (16 checks)');
}

main().catch(err=>{ console.error(err); process.exit(1); });
