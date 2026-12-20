const {transition}=require('./status')
function connect(ctx,invalidate){
  const svc=k=>ctx.GetService(k)
  const api=svc('Server'), sessions=svc('Sessions'), tabs=svc('Tabs')
  const current=()=>svc('Servers').Current()
  const notify=title=>svc('Toast').Show({title})
  const empty=server=>({server,projects:[],sessions:[],loading:true})
  let state=empty(current()),generation=0
  const live=new Map()
  const removed=new Set()
  // GUI 1.15+ exposes Session.status. Keep V2 events for older hosts and API-only rows.
  const requests=new Map(), outcomes=new Map()
  function onEvent({serverId,type,data}){
    if(serverId!==state.server||serverId!==current())return
    const item=type==='form.created'?data?.form:data
    const id=item?.sessionID
    if(!id||removed.has(serverId+':'+id))return
    if(type.startsWith('session.execution.')){
      requests.delete(id)
      outcomes.set(id,{error:type==='session.execution.failed',generation})
    }else{
      const request=type==='permission.replied'?item.requestID:item.id
      if(!request)return
      const key=type.split('.')[0]+':'+request
      const pending=requests.get(id)||new Set()
      if(type==='permission.asked'||type==='form.created')pending.add(key)
      else pending.delete(key)
      if(pending.size)requests.set(id,pending)
      else requests.delete(id)
    }
    invalidate()
  }
  for(const type of ['permission.asked','permission.replied','form.created','form.replied','form.cancelled',
    'session.execution.started','session.execution.failed','session.execution.succeeded','session.execution.interrupted']){
    api?.OnEvent?.(type)?.Connect(onEvent)
  }
  function flags(row){
    const {id,status,busy}=row
    if(status!=null)return {...row,pending:status==='waiting-permission'||status==='waiting-question',error:status==='error'}
    const pending=requests.has(id)
    return {...row,pending,error:!pending&&(outcomes.get(id)?.error??(!busy&&row.outcome==='failed'))}
  }
  function observe(s){
    const key=s.serverId+':'+s.id
    const old=live.get(key)
    const routed=sessions.Routed()
    const active=!!routed&&routed.id===s.id&&routed.serverId===s.serverId
    const next=transition(old,{busy:s.busy,active},svc('System').Now())
    live.set(key,next)
    invalidate()
    return old?.busy!==s.busy
  }
  async function read(path,server){
    const res=await api.RequestAsync('GET',path,undefined,{server})
    if(!res.ok)throw Error(res.error||'读取会话或项目失败')
    return res.json
  }
  async function refresh(){
    const server=current(), token=++generation
    if(server!==state.server){
      requests.clear()
      outcomes.clear()
      state=empty(server)
    }
    if(!server){state={...empty(null),loading:false,error:'未连接服务器'};invalidate();return}
    const stale=()=>generation!==token||current()!==server
    try{
      const list=await read('/api/project',server)
      if(stale())return
      const projects=list.map(p=>({...p,directory:p.canonical,serverId:server}))
      const rows=new Map()
      let cursor=''
      do{
        const page=await read('/api/session?archived=false&limit=100'+(cursor?'&cursor='+api.EncodeUri(cursor):''),server)
        if(stale())return
        const before=rows.size
        for(const r of page.data){
          const t=r.time||{}
          rows.set(r.id,{id:r.id,title:r.title,serverId:server,parentId:r.parentID,
            projectId:r.projectID,directory:r.location?.directory,created:t.created,updated:t.updated,
            busy:t.busy>(t.idle||0),started:t.busy,idle:t.idle,archived:!!t.archived,outcome:r.outcome,
            unread:t.idle>(t.viewed||0),duration:t.idle>=t.busy?t.idle-t.busy:undefined})
        }
        if(rows.size===before)break
        cursor=page.cursor?.next
      }while(cursor)
      for(const id of rows.keys())removed.delete(server+':'+id)
      // A response that was already in flight cannot supersede a newer execution event.
      for(const [id,event] of outcomes)if(event.generation<token&&rows.get(id)?.outcome!=null)outcomes.delete(id)
      state={server,projects,sessions:Array.from(rows.values()),loading:false}
      for(const x of state.sessions){
        const k=server+':'+x.id
        if(!live.has(k)||live.get(k).busy===x.busy)live.set(k,{busy:x.busy,started:x.started,duration:x.duration})
      }
    }catch(e){
      if(!stale())state={...state,loading:false,error:String(e.message||e)}
    }
    invalidate()
  }
  function snapshot(){
    const server=current()
    if(!server||state.server!==server)return server?empty(server):{...empty(null),error:'未连接服务器'}
    const rows=new Map(state.sessions.map(x=>[x.id,x]))
    const active=sessions.Routed()
    for(const s of sessions.List({server})){
      if(s.serverId!==server||s.parentId||removed.has(server+':'+s.id))continue
      const prev=rows.get(s.id)
      if(!prev&&!state.loading&&!state.error&&!s.busy&&!(active?.id===s.id&&active.serverId===server))continue
      const timing=live.get(server+':'+s.id)
      rows.set(s.id,{...prev,...s,projectId:s.projectId??prev?.projectId,
        unread:timing?.unread??prev?.unread,duration:timing?.duration??prev?.duration,
        started:timing?.started??(s.busy&&!prev?.busy?undefined:prev?.started)})
    }
    return {...state,active:active?.serverId===server?active.id:null,
      sessions:Array.from(rows.values(),flags).sort((a,b)=>(b.updated||0)-(a.updated||0))}
  }
  function open(row){
    if(row.serverId!==current())return false
    const ok=tabs.Open({server:row.serverId,sessionId:row.id})
    if(!ok)notify('打开会话失败')
    return !!ok
  }
  function create(project){
    if(!current()||project&&project.serverId!==current())return
    const ok=tabs.Open({server:current(),directory:project?.directory})
    if(!ok)notify('无法新建草稿')
    return ok
  }
  async function createChat(){
    const server=current()
    if(!server)return null
    try{
      const res=await api.RequestAsync('POST','/api/experimental/location/scratch',undefined,{server})
      if(!res.ok||typeof res.json?.directory!=='string'||!res.json.directory)throw Error('scratch 不可用')
      if(current()!==server)return null
      const id=tabs.Open({server,directory:res.json.directory})
      if(!id)throw Error('无法打开草稿')
      return id
    }catch(e){
      notify('无法创建无项目对话：'+String(e.message||e))
      return null
    }
  }
  function remove(key){
    removed.add(key)
    const prefix=state.server+':'
    if(key.startsWith(prefix)){
      requests.delete(key.slice(prefix.length))
      outcomes.delete(key.slice(prefix.length))
    }
    state.sessions=state.sessions.filter(x=>x.serverId+':'+x.id!==key)
    invalidate()
  }
  return {snapshot,refresh,current,open,create,createChat,notify,svc,observe,remove}
}
module.exports={connect}
