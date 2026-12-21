const test=require('node:test'),assert=require('node:assert/strict')
const {fixture}=require('./fixture')
test('色板、色相、RGB 与 HEX 双向同步，取消不写入',async()=>{
  const a=fixture()
  await a.ready
  const page=key=>a.render('groups').find(x=>x.key===key)
  const get=key=>a.dialog().find(x=>x.key===key)
  page('section-3').onPress()
  page('color-projects-headerSummary-running').onPress()
  get('picker-hue').onDrag({phase:'down',fx:2/3})
  get('picker-sv').onDrag({phase:'down',fx:1,fy:0})
  assert.equal(get('picker-hex').editor.Text(),'#0000ff')
  get('picker-r').editor.SetText('255')
  assert.equal(get('picker-hex').editor.Text(),'#ff00ff')
  get('picker-g').editor.SetText('256')
  assert.ok(get('picker-save').disabled)
  get('picker-hex').editor.SetText('#123456')
  assert.equal(get('picker-g').editor.Text(),'52')
  get('picker-save').onPress()
  assert.equal(a.prefs().config.projects.headerSummaryDotColors.running,'#123456')
  assert.equal(a.prefs().config.projects.projectSummaryDotColors.running,'#06b6d4')
  page('color-projects-headerSummary-unread').onPress()
  get('picker-hex').editor.SetText('#ffffff')
  a.dismiss()
  assert.equal(a.prefs().config.projects.headerSummaryDotColors.unread,'#347fea')
})
async function setup(confirmed=true,success=true){
  const a=fixture({seed:{config:{projects:{sort:4,showEmptyProjects:true}}},beforeInit:s=>{
    const api=s.Server.RequestAsync
    s.Dialog.ConfirmAsync=async()=>confirmed
    s.Server.RequestAsync=async(m,p,b,o)=>{
      const r=await api(m,p,b,o)
      if(p==='/api/project')r.json.push({id:'q',canonical:'D:/target'})
      if(m==='GET'&&p.startsWith('/api/session?'))r.json.data[1].projectID='p'
      if(m==='POST')return {ok:success}
      return r
    }
  }})
  await a.ready
  return a
}
async function drag(a,dy){
  const row=a.render().find(x=>x.key==='local:project:p-local:a')
  const fn=row.children[0]?.onDrag
  assert.equal(typeof fn,'function')
  for(const phase of ['down','move','up'])fn({phase,dy:phase==='down'?0:dy})
  await a.flush()
}
test('时间排序下可拖动，会话顺序保存为手动',async()=>{
  const a=await setup()
  await drag(a,42)
  assert.equal(a.prefs().config.projects.sort,4)
  assert.deepEqual(a.prefs().orders['local:local:project:p'],['local:b','local:a'])
  assert.equal(a.writes.length,0)
})
test('拖到视口边缘请求滚动，取消后不提交',async()=>{
  const a=await setup()
  a.setBounds('sidebarContent',{x:11,y:48,width:238,height:566})
  const row=a.render().find(x=>x.key==='local:project:p-local:a')
  const fn=row.children[0]?.onDrag
  assert.ok(fn)
  fn({phase:'down',dy:0})
  fn({phase:'move',dy:200})
  await a.tick()
  assert.ok(a.render().find(n=>n.key==='sidebar-scroll').scrollToIndex>0)
  fn({phase:'up',dy:200,cancelled:true})
  assert.equal(a.writes.length,0)
})
test('跨项目松手提交原生 move，失败或取消不改排序',async()=>{
  for(const [confirm,ok] of [[false,true],[true,false],[true,true]]){
    const a=await setup(confirm,ok)
    await drag(a,82)
    assert.equal(a.writes.length,confirm?1:0)
    if(confirm)assert.deepEqual(a.writes[0],['POST','/api/session/a/move',{directory:'D:/target'},{server:'local'}])
    if(confirm&&ok)assert.deepEqual(a.prefs().orders['local:local:project:q'],['local:a'])
    else assert.equal(a.prefs().orders,undefined)
  }
})
