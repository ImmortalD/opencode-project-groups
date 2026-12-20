const path=require('node:path'),fs=require('node:fs')
function fixture(options={}){
  const root=path.resolve(__dirname,'../project-groups'),cache={},slots={},pages={},opened=[],writes=[]
  const signal=()=>{
    let n=0
    const handlers=[]
    return {Connect:f=>handlers.push(f),Fire:(...args)=>{n++;for(const f of handlers)f(...args)},Version:()=>{options.onSignalVersionRead?.();return n}}
  }
  const ui=new Proxy({icon:(name,props)=>({kind:'icon',name,...props}),hex:c=>c,text:(text,props)=>({text,...props}),rich:segments=>({text:segments.map(x=>x.text||x).join('')})},
    {get:(o,k)=>o[k]||((props,children)=>({kind:k,...props,children}))})
  const jobs=[],queued=[]
  const task={spawn:f=>jobs.push(f()),delay:(_s,f)=>queued.push(f)}
  function load(name){
    if(name==='@opencode/ui')return ui
    if(name==='@opencode/plugin')return {defineWindow:f=>f}
    if(!cache[name]){
      const mod={exports:{}}
      new Function('require','module','task',fs.readFileSync(path.join(root,name+'.js'),'utf8'))(load,mod,task)
      cache[name]=mod.exports
    }
    return cache[name]
  }
  let saved=structuredClone(options.seed||{})
  const layoutBounds={
    sidebar:{x:0,y:0,width:260,height:800},
    sidebarContent:{x:11,y:48,width:238,height:700},
    sidebarSections:{x:11,y:64,width:238,height:160},
    sessionHeader:{x:280,y:40,width:920,height:48},
    timelineViewport:{x:280,y:88,width:920,height:152},
    timelineFrame:{x:280,y:88,width:920,height:152},
    timelineContent:{x:380,y:100,width:720,height:140},
    composer:{x:300,y:300,width:800,height:48},
    composerDock:{x:280,y:360,width:920,height:120},
    ...(options.bounds||{})
  }
  const layoutChanged=signal()
  const services={
    System:{Now:()=>100000,UtcOffset:()=>0},I18n:{Date:String},
    Servers:{Current:()=>'local',Changed:signal()},
    Server:{OnEvent:signal,CanWrite:()=>true,IsLive:()=>true,EncodeUri:encodeURIComponent,
      RequestAsync:async(m,p,b,opt)=>{
        if(m!=='GET'){writes.push([m,p,b,opt]);return {ok:true}}
        return {ok:true,json:p==='/api/project'?[{id:'p',canonical:'D:/demo'}]:
          {data:[{id:'a',projectID:'p',time:{created:1,updated:2},title:'Demo'},{id:'b',time:{},title:'Chat'}]}}
      }},
    Sessions:{List:()=>[],Routed:()=>null,Changed:signal(),RoutedChanged:signal()},
    Tabs:{Open:x=>{opened.push(x);return 't'}},
    Store:{Value:()=>({Get:()=>saved,Set:x=>{saved=x},Changed:signal()})},
    Timeline:{Turns:()=>[],ActiveMessage:()=>null,Changed:signal(),ActiveMessageChanged:signal()},
    Windows:{ParentBounds:()=>({width:1200})},Toast:{Show:()=>{}},Dialog:{ConfirmAsync:async()=>true},
    App:{Route:()=>({kind:'session'})},
    Layout:{
      Narrow:()=>false,
      Bounds:region=>{
        const rect=layoutBounds[region]
        return rect?{...rect}:null
      },
      BoundsChanged:layoutChanged
    }
  }
  const ctx={CreateSignal:signal,CreateEditor:()=>{
    let text=''
    const Changed=signal()
    return {Focus(){},Text:()=>text,SetText:s=>{text=s;Changed.Fire(s)},Changed,KeyPressed:signal(),Version:Changed.Version}
  },GetService:k=>services[k],AddSlot:s=>slots[s.at]=s,AddSettingsPage:s=>pages[s.id]=s}
  let modal
  ctx.AddDialog=s=>pages[s.id]=s
  services.Dialog.Open=id=>{modal=id}
  services.Dialog.Close=()=>{modal=null}
  options.beforeInit?.(services)
  load('./init')(ctx)
  const memoCache=new Map()
  const view={Memo:(k,v,f)=>{
    if(!options.cacheMemo)return f()
    const old=memoCache.get(k)
    if(old?.v===v)return old.node
    const node=f()
    memoCache.set(k,{v,node})
    return node
  }}
  function flat(node){
    if(!node)return []
    const children=node.kind==='virtualList'?Array.from({length:node.count},(_,i)=>node.renderRow(i)):node.children||[]
    return [node,...children.flatMap(flat)]
  }
  const render=(name='sidebar.section',props={})=>flat((slots[name]||pages[name]).render(view,props))
  const ready=Promise.all(jobs.slice())
  const flush=()=>Promise.all(jobs.slice())
  async function tick(){for(const f of queued.splice(0))jobs.push(f());await flush()}
  const setBounds=(region,rect)=>{
    if(rect==null)delete layoutBounds[region]
    else layoutBounds[region]={...rect}
    layoutChanged.Fire({region,bounds:rect==null?undefined:{...rect}})
  }
  const clearBounds=region=>setBounds(region,null)
  return {render,opened,writes,services,slots,ready,flush,tick,setBounds,clearBounds,pendingDelays:()=>queued.length,prefs:()=>saved,
    bounds:()=>structuredClone(layoutBounds),
    dialog:()=>modal?render(modal):[],dismiss:()=>{pages[modal].onDismiss();modal=null}}
}
module.exports={fixture}
