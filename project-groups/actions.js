const {execute}=require('./batch')
const {sorts,formats}=require('./query')
const {groups,labels,hasProject}=require('./groups')
const {toggle}=require('./controls')
const item=(id,title,checked)=>({id,title,checked})
const sep={kind:'separator'}
const sub=(title,children)=>({title,children})

function actions(host,store){
  const {svc,current,notify}=host
  const dialog=()=>svc('Dialog')
  const confirm=(action,n)=>{
    const del=action==='delete',label=del?'删除':'归档'
    return dialog().ConfirmAsync({title:label+'选中的 '+n+' 个会话？',
      body:del?'此操作无法撤销。':'归档后将不再显示在会话列表中。',confirmLabel:label,cancelLabel:'取消',destructive:del})
  }
  function flag(key,patch){
    const flags=store.get().flags
    store.set({flags:{...flags,[key]:{...flags[key],...patch}}})
  }
  function opened(x){
    if(host.open(x)&&x.unread)flag(x.key,{unread:false,idle:x.idle||0})
  }
  async function run(rows,selected,action,recheck){
    const server=rows[0]?.serverId
    const index=new Map(rows.map(x=>[x.key,x]))
    let mutated=false
    const operations={current,confirm,apply:async(key,kind)=>{
        const x=index.get(key)
        const api=svc('Server')
        const url='/api/session/'+api.EncodeUri(x.id)
        const send=async(method,body,suffix='')=>{
          if(current()!==server||!api.CanWrite())return false
          const response=await api.RequestAsync(method,url+suffix,body,{server})
          if(response.ok)mutated=true
          return response.ok
        }
        if(kind==='read'||kind==='unread'){
          if(kind==='read'&&x.idle&&!await send('POST',{idle:x.idle},'/view'))return false
          flag(key,{unread:kind==='unread',idle:x.idle||0})
          return true
        }
        if(kind==='rename'){
          const title=await dialog().PromptAsync({title:'重命名',initial:x.title})
          if(!title?.trim())return true
          return send('PATCH',{title:title.trim()})
        }
        if(kind==='archive'||kind==='delete'){
          const ok=kind==='archive'?await send('PATCH',{archived:true}):await send('DELETE')
          if(ok)host.remove(key)
          return ok
        }
        return false
      }}
    if(recheck)operations.recheck=recheck
    const result=await execute({server,keys:Array.from(index.keys())},selected,action,operations)
    if(mutated)await host.refresh()
    if(result.failed.length)notify(result.failed.length+' 个会话操作失败，请检查连接和写入权限')
    return result
  }
  function closeRows(rows,project){
    const tabs=svc('Tabs'),server=current(),p=store.get()
    const ids=new Set(rows.map(x=>x.id))
    const path=dir=>String(dir||'').replace(/\\/g,'/').replace(/\/+$/,'').replace(/^[A-Za-z]:.*/,s=>s.toLowerCase())
    const directory=path(project?.directory)
    for(const t of tabs.List()){
      if(t.server!==server)continue
      if(t.sessionId?ids.has(t.sessionId):directory&&path(t.directory)===directory)tabs.Close(t.id)
    }
    if(project){
      store.set({closedProjects:Array.from(new Set([...p.closedProjects,project.key]))})
    }else{
      const flags={...p.flags}
      for(const row of rows)flags[row.key]={...flags[row.key],closed:true}
      store.set({flags})
    }
  }
  async function projectMenu(e,project){
    const id=await svc('Menu').OpenAsync({x:e.x,y:e.y,items:[
      {...item('explorer','文件资源管理器'),icon:'folder'},sep,
      {...item('copy-path','复制路径'),icon:'copy'},sep,item('close-project','关闭')
    ]})
    if(!id||project.serverId!==current())return
    if(id==='close-project'){
      const rows=host.snapshot().sessions.filter(s=>s.projectId===project.id)
      return closeRows(rows,project)
    }
    const path=project.directory
    if(!path)return notify('项目路径不可用')
    if(id==='copy-path'){
      try{svc('System').CopyText(path)}catch{return notify('复制项目路径失败')}
      return notify('已复制项目路径')
    }
    if(id!=='explorer')return
    if(!svc('Server').IsLocal()||!/^[A-Za-z]:[\\/]/.test(path))return notify('仅支持打开本机磁盘上的项目目录')
    // Use a directory-only path and pass it as a single argument without a shell.
    const dir=path.replace(/\//g,'\\').replace(/\\+$/,'')+'\\.'
    try{
      if(svc('Process').Spawn({program:'explorer.exe',args:[dir]}))return
    }catch{}
    notify('无法打开文件资源管理器')
  }
  async function menu(e,x,sorted){
    const options=[item('rename','重命名'),item('pin',x.pin?'取消置顶':'置顶'),
      item(x.unread?'read':'unread',x.unread?'标记为已读':'标记为未读'),sep,
      sub('复制',[item('copy-id','会话 ID'),item('copy-title','会话标题'),
        ...(hasProject(x.projectId)?[item('copy-projectId','关联项目 ID')]:[])]),
      sep,item('close','关闭标签页'),item('others','关闭其他标签页'),item('below','关闭下方标签页'),sep,
      sub('隐藏',[item('hide','收到回复前隐藏'),item('archive','归档')]),
      {...item('delete','删除…'),danger:true}]
    const id=await svc('Menu').OpenAsync({x:e.x,y:e.y,items:options})
    if(!id||x.serverId!==current())return
    if(id.startsWith('copy-'))return svc('System').CopyText(x[id.slice(5)])
    if(id==='pin')return flag(x.key,{pin:!x.pin})
    if(id==='hide')return flag(x.key,{hidden:true,idle:x.idle||0})
    if(['close','others','below'].includes(id)){
      const live=new Map(host.snapshot().sessions.map(s=>[s.id,s]))
      const pos=sorted.findIndex(row=>row.key===x.key)
      if(pos<0||!live.has(x.id)||live.get(x.id).projectId!==x.projectId)return
      const targets=sorted.filter((row,i)=>{
        const s=live.get(row.id)
        if(!s||row.serverId!==x.serverId||row.projectId!==x.projectId||s.projectId!==x.projectId)return false
        return id==='close'?i===pos:id==='others'?i!==pos:i>pos
      })
      return closeRows(targets)
    }
    return run([x],[x.key],id)
  }
  async function quick(only,anchorKey){
    const c=store.get().config[only]
    const choices=(field,names)=>names.map((name,i)=>item(field+i,name,c[field]===i))
    const options=[sub('会话排序',sorts.map((name,i)=>item('sort'+(i+1),name,c.sort===i+1)))]
    if(only!=='running'&&only!=='unread')options.push({title:'优先排序',detail:c.priority.map(k=>labels[k]).join(' → ')||'无',
        children:[item('running','运行中优先',c.priority.includes('running')),item('unread','未读优先',c.priority.includes('unread')),item('none','取消优先排序',!c.priority.length)]})
    const fields=[['line','显示时间行'],['created','创建时间'],['updated','更新时间']]
    if(only!=='running')fields.unshift(['unreadDuration','显示上次回复耗时'])
    if(only!=='unread')fields.unshift(['duration','运行中显示耗时'])
    options.push(sub('会话信息',fields.map(([k,n])=>item(k,n,c[k]))),
      sub('时间显示格式',choices('format',formats)),sep,item('settings','会话分组设置…'))
    if(only==='projects')options.push(item('expand','展开所有项目'),item('collapse','折叠所有项目'))
    options.push(sep,item('reset','恢复此分组的默认设置'))
    const id=await svc('Menu').OpenAsync({anchorKey,items:options})
    if(!id)return
    if(id==='settings')return svc('Layout').OpenSettings('groups')
    if(id==='reset')return store.dispatch({only,reset:true})
    if(id==='expand'||id==='collapse'){
      const keys=groups(host.snapshot()).projects.map(x=>x.key)
      const folded=store.get().folded.filter(k=>k!=='projects'&&!keys.includes(k))
      return store.set({folded:id==='collapse'?[...folded,...keys]:folded})
    }
    let patch
    if(id.startsWith('sort'))patch={sort:+id.slice(4)}
    else if(id.startsWith('format'))patch={format:+id.slice(6)}
    else if(['running','unread','none'].includes(id))patch={priority:id==='none'?[]:toggle(c.priority,id)}
    else patch={[id]:!c[id]}
    store.dispatch({only,patch})
  }
  return {run,menu,projectMenu,quick,opened,flag}
}
module.exports={actions}
