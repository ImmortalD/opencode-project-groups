const {reorder}=require('./preferences')
const {eligible,rank}=require('./query')

function relocation(host,store){
  const pending=new Set()
  let confirmed=false
  return async function relocate(session,target,anchor,placement){
    const server=session.serverId,dir=target.directory
    if(pending.has(session.key)||server!==host.current()||target.serverId!==server)return
    if(!dir)return host.notify('目标项目没有可用的工作目录')
    const api=host.svc('Server')
    pending.add(session.key)
    try{
      if(!confirmed&&!await host.svc('Dialog').ConfirmAsync({
        title:'将会话移至「'+target.name+'」？',
        body:'「'+session.title+'」将保留历史，后续操作使用目录：\n'+dir+'\n本窗口后续跨项目拖动将直接移动。',
        confirmLabel:'移动会话',cancelLabel:'取消'
      }))return
      const live=host.snapshot().sessions.find(x=>x.id===session.id)
      if(host.current()!==server||!live||live.projectId!==session.projectId||!api.CanWrite())
        return host.notify('会话已变化或服务器不可写，未移动')
      const res=await api.RequestAsync('POST','/api/session/'+api.EncodeUri(session.id)+'/move',{directory:dir},{server})
      if(!res.ok)return host.notify('移动失败：'+(res.error||'服务器未接受请求'))
      confirmed=true
      const p=store.get(),orders={...p.orders},cfg=p.config.projects
      const source=server+':'+server+':project:'+session.projectId,dest=server+':'+target.key
      if(orders[source])orders[source]=orders[source].filter(k=>k!==session.key)
      const items=eligible(target.children,cfg,0,false,true,orders[dest])
      const keys=items.map(x=>x.key).filter(k=>k!==session.key)
      const ref=items.find(x=>x.key===anchor)
      orders[dest]=ref?reorder([...keys,session.key],session.key,anchor,placement):[session.key,...keys]
      const projects={...cfg}
      if(ref&&rank(ref,cfg)!==rank(session,cfg))projects.priority=[]
      store.set({orders,config:{...p.config,projects},folded:p.folded.filter(k=>k!==target.key)})
      await host.refresh()
      host.notify('已提交移动至「'+target.name+'」')
    }catch(e){
      host.notify('移动会话时出错：'+String(e.message||e))
    }finally{pending.delete(session.key)}
  }
}
module.exports={relocation}
