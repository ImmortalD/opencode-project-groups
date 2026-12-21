const test=require('node:test'),assert=require('node:assert/strict')
const {execute}=require('../project-groups/batch')
const {fixture}=require('./fixture')
const scope={server:'local',keys:['a','b']}
test('取消和确认时切换服务器都不写入',async()=>{
  let server='local'
  const writes=[]
  const host={current:()=>server,confirm:async()=>false,apply:k=>writes.push(k)}
  await execute(scope,['a'],'delete',host)
  host.confirm=async()=>{server='remote';return true}
  await execute(scope,['a'],'archive',host)
  assert.equal(writes.length,0)
})
test('限制范围、去重、只留下失败项',async()=>{
  const writes=[]
  const result=await execute(scope,['a','a','b','c'],'archive',{current:()=>'local',confirm:async()=>true,
    apply:async k=>{writes.push(k);return k!=='b'}})
  assert.deepEqual(writes,['a','b'])
  assert.deepEqual(result.failed,['b'])
  assert.deepEqual(result.succeeded,['a'])
})
test('确认后剔除已离开当前范围的目标',async()=>{
  const writes=[]
  let active=['a','b']
  const result=await execute(scope,['a','b'],'delete',{
    current:()=>'local',
    confirm:async()=>{active=['b'];return true},
    recheck:()=>active,
    apply:async k=>{writes.push(k);return true}
  })
  assert.deepEqual(writes,['b'])
  assert.deepEqual(result.succeeded,['b'])
})
function batchAction(app,id,key='batch-toolbar',inspect=()=>{}){
  app.services.Menu={OpenAsync:async spec=>{inspect(spec.items);return id}}
  return app.render().find(n=>n.key===key).onContextMenu({x:10,y:12})
}
test('批量菜单不改变选择，空选禁用操作，退出独立且支持 Esc',async()=>{
  const app=fixture()
  await app.ready
  app.render().find(n=>n.label==='项目 · 批量选择').onPress()
  const row='local:project:p-local:a'
  assert.ok(!app.render().some(n=>['全选','完成','标为已读','归档','删除'].includes(n.text)))
  await batchAction(app,null,row,items=>{
    const actions=items.filter(i=>i.id)
    assert.deepEqual(actions.map(i=>i.title),['全选','标为已读','标为未读','归档','删除'])
    assert.ok(actions.slice(1).every(i=>i.enabled===false))
  })
  assert.ok(app.render().some(n=>n.text==='项目 · 已选 0 个会话'))
  app.render().find(n=>n.key===row).onPress()
  await batchAction(app,null,row,items=>assert.equal(items[0].title,'取消全选'))
  assert.ok(app.render().some(n=>n.text==='项目 · 已选 1 个会话'))
  await batchAction(app,'all')
  assert.ok(app.render().some(n=>n.text==='项目 · 已选 0 个会话'))
  app.render().find(n=>n.keys?.includes('Escape')&&n.onKey).onKey({keyName:'Escape'})
  assert.ok(app.render().some(n=>n.key==='sidebar-search'))
})
test('项目范围全选归档，确认数量与请求服务器正确',async()=>{
  const app=fixture()
  await app.ready
  let confirmation
  app.services.Dialog.ConfirmAsync=async spec=>{confirmation=spec;return true}
  app.render().find(n=>n.label==='项目 · 批量选择').onPress()
  assert.equal(app.render().some(n=>n.kind==='field'),false)
  await batchAction(app,'all')
  await batchAction(app,'archive')
  assert.match(confirmation.title,/1 个会话/)
  assert.deepEqual(app.writes,[['PATCH','/api/session/a',{archived:true},{server:'local'}]])
  app.render().find(n=>n.text==='退出').onPress()
  assert.ok(app.render().some(n=>n.kind==='field'))
})
test('确认期间会话离开未读分组后不删除',async()=>{
  let data=[{id:'a',projectID:'p',time:{created:1,updated:2,idle:5,viewed:1},title:'U'}]
  let finish,writes=[]
  const app=fixture({beforeInit:s=>{
    s.Server.RequestAsync=async(m,p,b,opt)=>{
      if(m!=='GET'){writes.push([m,p,b,opt]);return {ok:true}}
      return {ok:true,json:p==='/api/project'?[{id:'p',canonical:'D:/demo'}]:{data}}
    }
    s.Dialog.ConfirmAsync=()=>new Promise(r=>finish=r)
  }})
  await app.ready
  app.render().find(n=>n.label==='未读 · 批量选择').onPress()
  await batchAction(app,'all')
  const pending=batchAction(app,'delete')
  await Promise.resolve()
  data=[{id:'a',projectID:'p',time:{created:1,updated:2,idle:5,viewed:5},title:'U'}]
  app.services.Sessions.RoutedChanged.Fire()
  await app.tick()
  app.render()
  finish(true)
  await pending
  assert.deepEqual(writes,[])
})
test('失败项在视图收缩后仍保留勾选',async()=>{
  let finish
  const app=fixture({seed:{config:{projects:{maxRows:1}}},beforeInit:s=>{
    s.Server.RequestAsync=async(m,p,b,opt)=>{
      if(m==='GET')return {ok:true,json:p==='/api/project'?[{id:'p',canonical:'D:/demo'}]:
        {data:[{id:'a',projectID:'p',time:{created:2,updated:2},title:'A'},{id:'b',projectID:'p',time:{created:1,updated:1},title:'B'}]}}
      app.writes.push([m,p,b,opt]);return {ok:p!=='/api/session/b'}
    }
    s.Dialog.ConfirmAsync=()=>new Promise(r=>finish=r)
  }})
  await app.ready
  app.render().find(n=>n.label==='demo · 批量选择').onPress()
  app.render().find(n=>n.label==='全部').onPress()
  await batchAction(app,'all')
  const pending=batchAction(app,'archive')
  await Promise.resolve()
  const filter=app.render().find(n=>n.label==='回到首屏')
  assert.ok(filter)
  assert.equal(filter.disabled,true)
  filter.onPress()
  app.render()
  finish(true)
  await pending
  const all=app.render().find(n=>n.text==='全部')
  if(all){all.onPress();app.render()}
  const rows=app.render().filter(n=>n.key?.endsWith('-local:b'))
  const check=rows.flatMap(r=>r.children||[]).find(n=>n.kind==='checkbox')
  assert.equal(check?.checked,true)
  assert.equal(app.writes.length,2)
})
test('项目右键提供打开目录、复制路径和关闭，取消不操作',async()=>{
  const path='D:\\工作 目录\\A & B',calls=[],messages=[]
  const app=fixture({seed:{config:{projects:{showEmptyProjects:true}}},beforeInit:s=>{
    s.Server.RequestAsync=async(_,url)=>({ok:true,json:url==='/api/project'?
      [{id:'p',canonical:'D:/demo'},{id:'q',canonical:path}]:{data:[]}})
  }})
  await app.ready
  app.services.Process={Spawn:spec=>{calls.push(spec);return {}}}
  app.services.Server.IsLocal=()=>true
  app.services.System.CopyText=value=>calls.push(value)
  app.services.Toast.Show=({title})=>messages.push(title)
  let choice
  app.services.Menu={OpenAsync:async({items,x,y})=>{
    assert.deepEqual([x,y],[20,30])
    assert.deepEqual(items.map(i=>i.title||i.kind),['文件资源管理器','separator','复制路径','separator','关闭'])
    return items.find(i=>i.title===choice)?.id
  }}
  const row=id=>app.render().find(n=>n.kind==='frame'&&n.children?.[0]?.key==='local:project:'+id)
  for(const id of ['p','q'])assert.equal(typeof row(id)?.onContextMenu,'function')
  for(choice of ['取消','文件资源管理器','复制路径'])await row('q').onContextMenu({x:20,y:30})
  assert.deepEqual(calls,[{program:'explorer.exe',args:[path+'\\.']},path])
  assert.deepEqual(messages,['已复制项目路径'])
  app.services.Server.IsLocal=()=>false
  choice='文件资源管理器'
  await row('q').onContextMenu({x:20,y:30})
  assert.equal(calls.length,2)
  app.services.Server.IsLocal=()=>true
  app.services.Process.Spawn=()=>null
  choice='文件资源管理器'
  await row('p').onContextMenu({x:20,y:30})
  assert.match(messages.at(-1),/无法打开/)
})
for(const [action,expected] of [['close',['b']],['others',['a','c']],['below',['c']],['project',['a','b','c']]]){
  test('按项目列表顺序关闭且不影响其他项目或服务器：'+action,async()=>{
    const closed=[]
    const app=fixture({seed:{config:{projects:{maxRows:2}}},beforeInit:s=>{
      const data=['a','b','c','d'].map((id,i)=>({id,projectID:id==='d'?'q':'p',time:{updated:10-i}}))
      s.Server.RequestAsync=async(method,url)=>{
        assert.equal(method,'GET')
        return {ok:true,json:url==='/api/project'?[{id:'p',canonical:'D:/demo'},{id:'q',canonical:'D:/other'}]:{data}}
      }
      s.Tabs.List=()=>['d','c','a'].map(id=>({id,sessionId:id,server:'local'})).concat([
        {id:'remote',sessionId:'c',server:'remote'},{id:'draft',server:'local',directory:'D:\\demo'}])
      s.Tabs.Close=id=>closed.push(id)
      s.Menu={OpenAsync:async()=>action==='project'?'close-project':action}
    }})
    await app.ready
    const get=key=>app.render().find(n=>n.key===key)
    await get(action==='project'?'menu-local:project:p':'local:project:p-local:b').onContextMenu({})
    assert.deepEqual(closed.sort(),expected.filter(id=>id!=='b').concat(action==='project'?['draft']:[]))
    for(const id of ['a','b','c','d'])assert.equal(!!get('recent-local:'+id),!expected.includes(id),id)
    assert.equal(!!get('local:project:p'),action!=='project')
    assert.ok(get('local:project:q-local:d'))
    app.services.Sessions.RoutedChanged.Fire({id:expected[0],projectId:'p',serverId:'local'})
    assert.ok(get('recent-local:'+expected[0]))
    assert.ok(get('local:project:p'))
  })
}
test('右键复制、标记未读、置顶只作用于指定会话',async()=>{
  const app=fixture()
  await app.ready
  let action,copy
  app.services.Menu={OpenAsync:async()=>action}
  app.services.System.CopyText=x=>copy=x
  for(action of ['copy-id','unread','pin'])await app.render().find(n=>n.key==='recent-local:a').onContextMenu({x:1,y:1})
  assert.equal(copy,'a')
  assert.ok(app.prefs().flags['local:a'].pin)
  assert.ok(app.render().some(n=>n.key==='unread-local:a'))
  assert.equal(app.writes.length,0)
})
