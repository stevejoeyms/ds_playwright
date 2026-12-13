window.__ModuleLoader__.load({id:'@local/playwrightme-connection',factory:require=>{var module={exports:{}};var exports=module.exports;
const react=require("react");
const h=react.createElement;
const EDGE_REF="PLAYWRIGHT_MCP_EXTENSION_TOKEN";
const CHROME_REF="PLAYWRIGHT_MCP_EXTENSION_TOKEN_CHROME";
const USE_CHROME_REF="PLAYWRIGHTME_USE_CHROME";
const BROWSERS={msedge:{label:"Microsoft Edge",ref:EDGE_REF},chrome:{label:"Google Chrome",ref:CHROME_REF}};
const PANEL_ID="playwrightme";
const PANEL_TITLE="浏览器连接";
const PANEL_SUBTITLE="连接已登录的 Edge 或 Chrome，供 Harness 复用当前浏览器标签页。";
const STYLE={page:{padding:"28px 32px",height:"100%",overflowY:"auto",boxSizing:"border-box"},header:{marginBottom:"18px"},title:{margin:"0 0 6px 0",fontSize:"18px",fontWeight:600},subtitle:{margin:0,opacity:0.72,fontSize:"13px",lineHeight:1.5},card:{display:"flex",flexDirection:"column",gap:"12px",maxWidth:"560px"},field:{display:"flex",flexDirection:"column",gap:"6px"},label:{fontSize:"12px",fontWeight:500},select:{padding:"6px 8px",maxWidth:"260px"},row:{display:"flex",gap:"8px",alignItems:"center"},input:{flex:"1",padding:"6px 8px"},hint:{opacity:0.72,fontSize:"12px",lineHeight:1.5},bad:{color:"#b42318"},ok:{color:"#067647"}};

function normalizeToken(text){
  var out=String(text||"").trim();
  out=out.replace(/^(?:export\s+|set\s+|\$env:)/i,"").trim();
  if(out.indexOf("PLAYWRIGHT_MCP_EXTENSION_TOKEN")===0){var eq=out.indexOf("=");if(eq>0)out=out.slice(eq+1).trim();}
  if(out.length>1){var first=out.charAt(0),last=out.charAt(out.length-1);if((first==='"'&&last==='"')||(first==="'"&&last==="'"))out=out.slice(1,-1).trim();}
  return out;
}

function extractStatus(response){
  if(!response||typeof response!=="object")return undefined;
  if("ok" in response||"value" in response){
    if(response.ok===false)return "unavailable";
    return response.value&&typeof response.value==="object"?response.value.status:undefined;
  }
  return response.status;
}

function browserOf(value){return value==="chrome"?BROWSERS.chrome:BROWSERS.msedge;}

function Card(props){
  const status=react.useState({loading:true,browser:"msedge",configured:false,writable:true,edge:false,chrome:false,canSwitch:true,error:""});
  const state=status[0],setState=status[1];
  const draft=react.useState("");
  const value=draft[0],setValue=draft[1];
  const busy=react.useState(false);
  const working=busy[0],setWorking=busy[1];
  const note=react.useState("");
  const message=note[0],setMessage=note[1];

  const refresh=async function(){
    try{
      const result=await props.readStatus();
      if(!result||!result.ok){
        setState({loading:false,browser:"msedge",configured:false,writable:false,edge:false,chrome:false,canSwitch:false,error:"读取凭据失败"});
        return;
      }
      setState({loading:false,browser:result.browser,configured:!!result.configured,
        writable:result.writable!==false,edge:!!result.edge,chrome:!!result.chrome,
        canSwitch:result.canSwitch!==false,error:""});
    }catch(e){
      setState({loading:false,browser:"msedge",configured:false,writable:false,edge:false,chrome:false,canSwitch:false,error:"读取凭据失败"});
    }
  };
  react.useEffect(function(){refresh();},[]);
  if(props.view==="summary")return PANEL_SUBTITLE;

  const testConnection=async function(mode){
    setWorking(true);
    setMessage(mode==="saved"?"已保存，正在测试连接…":"正在测试连接…");
    const results={
      passed:"连接通过。业务系统登录状态需另行确认。",
      credentials:"连接凭据被拒绝，请核对当前浏览器的 Token。",
      extension:"扩展未响应，请确认已安装并启用。",
      runtime:"运行环境缺失，请检查插件安装或联系管理员。",
      busy:"浏览器正在使用，请稍后测试。",
      cleanup:"测试页未能关闭，请手动关闭 DSH 连接测试页。",
      restricted:"测试页操作受限，请检查浏览器策略。",
      stale:"连接已变更，请重新测试。",
      timeout:"连接超时，请检查扩展及测试页是否已关闭。",
      incomplete:"未完成回读，请确认扩展已连接并支持测试操作。"
    };
    let text="测试不可用（unknown），请检查配置或重试。";
    try{
      const response=await props.check(state.browser,mode);
      const nextStatus=extractStatus(response);
      text=results[nextStatus]||("测试不可用（"+(nextStatus||"unknown")+"），请检查配置或重试。");
    }catch(e){}finally{
      setMessage((mode==="saved"?"已保存。":"")+text);
      setWorking(false);
    }
  };
  const onSave=async function(){
    if(!value||working)return;
    setWorking(true);setMessage("");
    try{
      const result=await props.save(normalizeToken(value),state.browser);
      if(result&&result.ok){setValue("");setMessage("已保存 "+browserOf(state.browser).label+" Token，正在重连。");await refresh();await testConnection("saved");}
      else setMessage((result&&result.error)||"保存失败");
    }catch(e){
      setMessage("保存失败，请重试或联系管理员");
    }finally{
      setWorking(false);
    }
  };
  const onClear=async function(){
    if(working||!state.configured)return;
    setWorking(true);setMessage("");
    try{
      const result=await props.clear(state.browser);
      if(result&&result.ok){setMessage("已清除 "+browserOf(state.browser).label+" Token，连接将断开。");await refresh();}
      else setMessage((result&&result.error)||"清除失败");
    }catch(e){
      setMessage("清除失败，请重试或联系管理员");
    }finally{
      setWorking(false);
    }
  };
  const onBrowser=async function(event){
    var next=event&&event.target&&event.target.value==="chrome"?"chrome":"msedge";
    if(next===state.browser||working)return;
    setWorking(true);setMessage("");
    try{
      const result=await props.selectBrowser(next);
      if(result&&result.ok){setMessage("已切换到 "+browserOf(next).label+"，正在重连。");await refresh();}
      else setMessage((result&&result.error)||"切换失败");
    }catch(e){
      setMessage("切换失败，请重试或联系管理员");
    }finally{
      setWorking(false);
    }
  };

  const browser=browserOf(state.browser);
  const statusText=state.loading?"正在读取状态…":(state.error?state.error:(state.configured?"已保存 Token":"尚未保存 Token"));
  return h("div",{style:STYLE.card},[
    h("label",{key:"browser",style:STYLE.field},[
      h("span",{key:"name",style:STYLE.label},"浏览器"),
      h("select",{key:"select",style:STYLE.select,value:state.browser,disabled:working||state.loading||!state.canSwitch,onChange:onBrowser},[
        h("option",{key:"edge",value:"msedge"},"Microsoft Edge"),
        h("option",{key:"chrome",value:"chrome"},"Google Chrome"),
      ]),
    ]),
    h("p",{key:"status",style:state.configured?STYLE.ok:STYLE.hint},"当前 "+browser.label+"："+statusText+"（Edge "+(state.edge?"已保存":"未保存")+" · Chrome "+(state.chrome?"已保存":"未保存")+"）"),
    h("div",{key:"row",style:{...STYLE.row,flexWrap:"wrap"}},[
      h("input",{key:"input",type:"password",style:STYLE.input,value:value,placeholder:"粘贴 "+browser.label+" 扩展 Token",autoComplete:"off",spellCheck:false,disabled:working||!state.writable,onChange:function(e){setValue(e.target.value);},onKeyDown:function(e){if(e.key==="Enter")onSave();}}),
      h("button",{key:"save",type:"button",disabled:working||!value||!state.writable,onClick:onSave},"保存 / 替换"),
      h("button",{key:"test",type:"button",disabled:working||!state.configured,onClick:function(){return testConnection("manual");}},"测试连接"),
      h("button",{key:"clear",type:"button",disabled:working||!state.configured,onClick:onClear},"清除"),
    ]),
    message?h("p",{key:"msg",style:STYLE.hint},message):null,
    h("p",{key:"warn",style:STYLE.hint},"Token 仅保存在本机 DSH 凭据存储中（Edge 与 Chrome 各自独立）；连接时将随所选浏览器启动参数传递，本机管理员或 EDR 可见，请在受管设备上使用。"),
  ]);
}

function BrowserIcon(props){
  var size=(props&&props.size)||16;
  return h("svg",{width:size,height:size,viewBox:"0 0 24 24",fill:"none",stroke:"currentColor",strokeWidth:1.7,strokeLinecap:"round",strokeLinejoin:"round","aria-hidden":true},
    h("rect",{x:3,y:4,width:18,height:16,rx:2.5}),
    h("path",{d:"M3 9h18M8 4v5"})
  );
}

function Panel(props){
  return h("div",{style:STYLE.page},[
    h("div",{key:"header",style:STYLE.header},[
      h("h2",{key:"title",style:STYLE.title},PANEL_TITLE),
      h("p",{key:"subtitle",style:STYLE.subtitle},PANEL_SUBTITLE),
    ]),
    h(Card,Object.assign({key:"card"},props)),
  ]);
}

const inject=["connection","slots","locale","remote","remote.credentials"];
function apply(ctx){
  const api={
    check:async function(browser,mode){
      return ctx.connection.rpc.call("/api","playwrightme/check",{args:{browser:browser,mode:mode}});
    },
    readStatus:async function(){
      const response=await ctx.remote.credentials.describe([USE_CHROME_REF,EDGE_REF,CHROME_REF]);
      if(!response||!response.ok)return {ok:false};
      const views=response.value||{};
      const marker=views[USE_CHROME_REF]||{};
      const browser=marker.configured?"chrome":"msedge";
      const current=views[browserOf(browser).ref]||{};
      return {ok:true,browser:browser,configured:!!current.configured,writable:current.writable!==false,
        edge:!!(views[EDGE_REF]&&views[EDGE_REF].configured),chrome:!!(views[CHROME_REF]&&views[CHROME_REF].configured),
        canSwitch:marker.writable!==false};
    },
    save:async function(text,browser){
      if(!text)return {ok:false,error:"Token 为空"};
      const response=await ctx.remote.credentials.set(browserOf(browser).ref,text);
      return response&&response.ok?{ok:true}:{ok:false,error:"保存失败，请重试或联系管理员"};
    },
    clear:async function(browser){
      const response=await ctx.remote.credentials.unset(browserOf(browser).ref);
      return response&&response.ok?{ok:true}:{ok:false,error:"清除失败，请重试或联系管理员"};
    },
    selectBrowser:async function(browser){
      const next=browser==="chrome"?"chrome":"msedge";
      const response=next==="chrome"
        ?await ctx.remote.credentials.set(USE_CHROME_REF,"1")
        :await ctx.remote.credentials.unset(USE_CHROME_REF);
      return response&&response.ok?{ok:true}:{ok:false,error:"切换失败，请重试或联系管理员"};
    },
  };
  var registerMain=function(){return ctx.slots.inject("main",function(){return ctx.slots.register({name:"main",key:PANEL_ID},function(){return h(Panel,api);});});};
  var registerSidebar=function(){return ctx.slots.inject("sidebar.panellist",function(){return ctx.slots.register({name:"sidebar.panellist",id:PANEL_ID,order:60,label:function(){return PANEL_TITLE;}},BrowserIcon);});};
  if(typeof ctx.effect==="function"){
    ctx.effect(registerMain,"playwrightme-connection: main panel");
    ctx.effect(registerSidebar,"playwrightme-connection: sidebar launcher");
  }else{
    registerMain();
    registerSidebar();
  }
  try{globalThis.__playwrightmeConnection={registered:true,version:"0.1.11"};}catch(e){}
}
exports.apply=apply;exports.inject=inject;return module.exports}});