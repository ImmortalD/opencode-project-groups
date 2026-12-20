const labels={running:'运行中',unread:'未读',projects:'项目',recent:'最近',chats:'对话'}
function hasProject(id){
  return !!id&&id!=='global'&&!/^scratch-[0-9a-f]{8}-(?:[0-9a-f]{4}-){3}[0-9a-f]{12}$/i.test(id)
}
function groups({server,projects,sessions}){
  const result={running:[],unread:[],projects:[],recent:[],chats:[]}
  const index=new Map()
  function project(id,name,directory){
    if(!index.has(id)){
      const p={id,name:name||directory?.split(/[\\/]/).pop()||id,directory,
        key:server+':project:'+id,serverId:server,children:[]}
      index.set(id,p)
      result.projects.push(p)
    }
    return index.get(id)
  }
  for(const p of projects)if(hasProject(p.id))project(p.id,p.name,p.directory)
  for(const item of sessions){
    if(item.parentId||item.hidden||item.archived||item.serverId&&item.serverId!==server)continue
    const row={...item,key:server+':'+item.id,serverId:server}
    if(hasProject(row.projectId)){
      const p=project(row.projectId,null,row.directory)
      row.projectName=p.name
      p.children.push(row)
      result.recent.push(row)
    }else result.chats.push(row)
    if(row.busy)result.running.push(row)
    if(row.unread)result.unread.push(row)
  }
  return result
}
function decorate(snap,p){
  return {...snap,sessions:snap.sessions.map(x=>{
    const key=snap.server+':'+x.id,flag=p.flags[key]||{}
    return {...x,key,pin:flag.pin,hidden:flag.hidden&&!(x.idle>flag.idle),
      unread:flag.unread!=null&&!(x.idle>flag.idle)?flag.unread:x.unread&&x.id!==snap.active}
  })}
}
module.exports={labels,groups,decorate,hasProject}
