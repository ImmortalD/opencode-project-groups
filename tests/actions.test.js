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
test('项目范围全选归档，确认数量与请求服务器正确',async()=>{
  const app=fixture()
  await app.ready
  let confirmation
  app.services.Dialog.ConfirmAsync=async spec=>{confirmation=spec;return true}
  app.render().find(n=>n.label==='项目 · 批量选择').onPress()
  assert.equal(app.render().some(n=>n.kind==='field'),false)
  app.render().find(n=>n.text==='全选').onPress()
  await app.render().find(n=>n.text==='归档').onPress()
  assert.match(confirmation.title,/1 个会话/)
  assert.deepEqual(app.writes,[['PATCH','/api/session/a',{archived:true},{server:'local'}]])
  app.render().find(n=>n.text==='完成').onPress()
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
  app.render().find(n=>n.text==='全选').onPress()
  const pending=app.render().find(n=>n.text==='删除').onPress()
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
  app.render().find(n=>n.text==='全选').onPress()
  const pending=app.render().find(n=>n.text==='归档').onPress()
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
test('项目右键仅打开和复制所选项目目录，取消不操作',async()=>{
  const path='D:\\工作 目录\\A & B',calls=[],messages=[]
  const app=fixture({beforeInit:s=>{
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
    assert.deepEqual(items.map(i=>i.title||i.kind),['文件资源管理器','separator','复制路径'])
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
