const {labels,directoryPath}=require('./groups')
const keys=Object.keys(labels)
const {valid}=require('./icons')
const unique=xs=>Array.from(new Set(Array.isArray(xs)?xs:[]))
const validKeys=xs=>unique(xs).filter(k=>keys.includes(k))
const plainObject=v=>v&&typeof v==='object'&&!Array.isArray(v)?v:{}
const stringList=xs=>unique(xs).filter(k=>typeof k==='string')
const colors={running:'#06b6d4',unread:'#f59e0b',pending:'#f97316',error:'#ef4444'}
const parts=['dot','number','text']
function summaryConfig(c,field,items,group){
  const shown={},enabled={},ink={}
  const order=unique(c[field]).filter(k=>items.includes(k))
  const hidden=group==='unread'?'running':group==='running'||group==='chats'?'unread':null
  if(items.includes('unread')&&order.includes('running')&&!order.includes('unread'))order.splice(order.indexOf('running')+1,0,'unread')
  if(items.includes('running')&&order.includes('unread')&&!order.includes('running'))order.splice(order.indexOf('unread'),0,'running')
  for(const k of items){
    if(!order.includes(k))order.push(k)
    shown[k]=c[field+'Shown']?.[k]??(k!==hidden)
    if(!colors[k]){
      const xs=c[field+'Parts']?.[k],color=c[field+'DotColors']?.[k]
      enabled[k]=Array.isArray(xs)?unique(xs).filter(x=>x==='number'||x==='text'):['number','text']
      ink[k]=valid(color)?color:'#737984'
      continue
    }
    const badge=k==='unread'&&group!=='unread'
    const legacy=field==='projectSummary'?'itemUnread':'unread'
    const xs=c[field+'Parts']?.[k]??(badge?c[legacy]:undefined)
    const color=c[field+'DotColors']?.[k]??(badge?(hidden===k?c.color:c[legacy+'Color']):undefined)
    enabled[k]=Array.isArray(xs)?unique(xs.map(x=>badge&&x==='icon'?'dot':x)).filter(x=>parts.includes(x)):
      badge?['dot','number']:parts.slice()
    ink[k]=valid(color)?color:badge?'#347fea':colors[k]
  }
  return {[field]:order,[field+'Shown']:shown,[field+'Parts']:enabled,[field+'DotColors']:ink}
}
function defaults(key,raw={}){
  const items=key==='running'?['running']:Object.keys(colors).filter(k=>key!=='unread'||k!=='running')
  if(key!=='chats')items.push('projects')
  if(key!=='running'&&key!=='unread')items.push('sessions')
  const base={sort:4,priority:[],maxRows:5,updatedDays:0,createdDays:0,keep:true,
    duration:true,unreadDuration:true,line:true,created:true,updated:true,
    reverse:false,createdLabel:true,updatedLabel:true,format:0,relativeDays:30,
    sessionStatuses:Object.keys(colors)}
  const c={...base,...raw,...summaryConfig(raw,'headerSummary',items,key)}
  if(key==='projects')Object.assign(c,{showEmptyProjects:raw.showEmptyProjects===true},
    summaryConfig(raw,'projectSummary',['running','unread','pending','error','sessions'],key))
  c.sessionStatuses=items.filter(k=>colors[k]&&(!Array.isArray(raw.sessionStatuses)||raw.sessionStatuses.includes(k)))
  if(!Array.isArray(raw.sessionStatuses)&&raw.mark==='')c.sessionStatuses=c.sessionStatuses.filter(k=>k!=='unread')
  for(const old of ['sessionColor','color','mark','showRead'])delete c[old]
  if(![1,2,3,4].includes(c.sort))c.sort=4
  if(!Number.isInteger(c.maxRows)||c.maxRows<1||c.maxRows>9999)c.maxRows=5
  for(const field of ['unread','itemUnread']){
    delete c[field]
    delete c[field+'Color']
    delete c[field+'Zero']
  }
  c.priority=unique(c.priority).filter(k=>k==='running'||k==='unread')
  if(key==='running'||key==='unread')Object.assign(c,{priority:[],updatedDays:0,createdDays:0,keep:true})
  return c
}
function normalize(raw){
  const p=plainObject(raw)
  const config={}
  for(const key of keys){
    config[key]=defaults(key,plainObject(p.config?.[key]))
  }
  const orders=Object.fromEntries(Object.entries(plainObject(p.orders)).flatMap(([key,list])=>
    Array.isArray(list)?[[key,stringList(list)]]:[]))
  const icons=Object.fromEntries(Object.entries(plainObject(p.icons)).filter(([,value])=>value&&typeof value==='object'&&!Array.isArray(value)))
  const flags=Object.fromEntries(Object.entries(plainObject(p.flags)).filter(([,value])=>value&&typeof value==='object'&&!Array.isArray(value)))
  const nav=plainObject(p.nav)
  const distance=Number.isInteger(nav.distance)&&nav.distance>=-500&&nav.distance<=999?nav.distance:require('./geometry').defaultDistance
  if(!p.orderVersion)for(const id of Object.keys(orders)){
    const key=orderGroup(id)
    if(key&&p.config?.[key]?.sort>0)delete orders[id]
  }
  return {...p,config,undo:null,orderVersion:1,hideNativeSessions:p.hideNativeSessions!==false,order:Array.from(new Set([...validKeys(p.order),...keys])),
    hidden:validKeys(p.hidden).filter(k=>k!=='projects'),folded:stringList(p.folded),
    icons,orders,flags,closedProjects:stringList(p.closedProjects),initials:p.initials!==false,
    hiddenDirectories:stringList(p.hiddenDirectories).map(directoryPath).filter(Boolean),
    nav:{show:true,length:17,gap:10,preview:'qa',...nav,distance}}
}
function orderGroup(id){
  if(id.includes(':project:'))return 'projects'
  return keys.find(k=>id.endsWith(':'+k))
}
function update(p,a){
  const next={...p,config:{...p.config},undo:null}
  if(a.undo&&p.undo){
    next.config[p.undo.key]=p.undo.value
    next.orders=p.undo.orders
  }else if(a.icon){
    next.icons={...p.icons,[a.icon]:a.value}
  }else if(a.global){
    Object.assign(next,a.global)
  }else if(keys.includes(a.only)){
    const key=a.only
    if(a.reset)next.undo={key,value:p.config[key],orders:p.orders}
    if(a.reset||a.patch?.sort){
      next.orders=Object.fromEntries(Object.entries(p.orders).filter(([id])=>orderGroup(id)!==key))
    }
    const c=a.reset?defaults(key):{...p.config[key],...a.patch}
    if(!c.created&&!c.updated){
      if(a.patch?.line)c.created=c.updated=true
      else c.line=false
    }
    next.config[key]=c
  }
  return next
}
function reorder(keys,from,to,placement){
  if(from===to||!keys.includes(from)||!keys.includes(to))return keys
  const result=keys.filter(k=>k!==from)
  result.splice(result.indexOf(to)+(placement==='after'?1:0),0,from)
  return result
}
function ordered(rows,order){
  if(!Array.isArray(order))return rows
  const index=new Map(order.filter(k=>typeof k==='string').map((k,i)=>[k,i]))
  return rows.slice().sort((a,b)=>(index.get(a.key)??order.length)-(index.get(b.key)??order.length))
}
function preferences(ctx,changed){
  const store=ctx.GetService('Store').Value('preferences',{})
  let value=normalize(store.Get())
  store.Changed.Connect(raw=>{
    if(raw==null)return
    const previous=value
    value=normalize(raw)
    if(previous.undo&&JSON.stringify(previous.config)===JSON.stringify(value.config)&&
      JSON.stringify(previous.orders)===JSON.stringify(value.orders))value.undo=previous.undo
    changed.Fire()
  })
  function dispatch(a){
    value=update(value,a)
    store.Set({...value,undo:null})
    changed.Fire()
  }
  return {get:()=>value,dispatch,set:global=>dispatch({global})}
}
module.exports={normalize,defaults,orderGroup,update,reorder,ordered,preferences}
