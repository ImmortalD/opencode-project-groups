// 仅离屏场景。不要传入真实服务器地址或 --realtime。
const fs=require('node:fs'),path=require('node:path'),os=require('node:os')
const {spawnSync}=require('node:child_process')
const assert=require('node:assert/strict')
const exe=process.env.OPENCODE_DESKTOP||path.join(process.env.LOCALAPPDATA,'Programs/@opencode-aidesktop/opencode-desktop.exe')
const folder=fs.mkdtempSync(path.join(os.tmpdir(),'groups-smoke-'))
const plugin=path.resolve(__dirname,'../project-groups')
function run(scene,events=[],size='1440x900',at=1.9){
  const script=path.join(folder,'events.json'),tree=path.join(folder,'tree.json')
  fs.writeFileSync(script,JSON.stringify(events))
  const r=spawnSync(exe,['--scene',scene,'--plugin-dir',plugin,'--script',script,'--size',size,'--tree',tree,'--at',String(at)],{encoding:'utf8',timeout:20000})
  const log=r.stdout+r.stderr
  assert.equal(r.status,0,log)
  assert.doesNotMatch(log,/plugin project-groups:.*Error/i)
  return JSON.parse(fs.readFileSync(tree,'utf8')).elements
}
function click(nodes,find,at=0.5){
  const node=nodes.find(find)
  assert.ok(node,String(find))
  const [x,y,w,h]=node.rect
  return {t:at,type:'click',x:x+w/2,y:y+h/2}
}
// 只使用插件自身的滚动区。
function scrollIntoView(nodes,find){
  const viewport=nodes.find(n=>n.key==='sidebar-scroll')
  const node=nodes.find(find)
  assert.ok(node,String(find))
  assert.ok(viewport?.rect[3]>0)
  const [,,vw,vh]=viewport.rect
  const [,,w,h]=node.rect
  const cy=node.rect[1]+h/2,vy=viewport.rect[1]+vh/2
  if(cy>=viewport.rect[1]+4&&cy<=viewport.rect[1]+vh-4)return []
  return [{t:0.2,type:'wheel',x:viewport.rect[0]+vw/2,y:viewport.rect[1]+vh/2,dy:Math.round(vy-cy)}]
}
const initial=require('./settings-click.json')
const settings=run('settings',initial)
{
  const events=[...initial,click(settings,n=>n.key==='hidden-path'),
    {t:.75,type:'type',text:'D:/Work/multica'},click(settings,n=>n.text==='添加',2)]
  const added=run('settings',events,undefined,2.4)
  assert.ok(added.some(n=>n.text==='D:\\Work\\multica'))
  const removed=run('settings',[...events,click(added,n=>n.text==='移除',2.5)],undefined,3)
  assert.ok(!removed.some(n=>n.text==='D:\\Work\\multica'))
  console.log('hidden directory add and remove OK')
}
for(const [tab,id,text,preview] of [
  ['tab-nav','nav-distance','-42','-42 px'],
  ['section-1','running-maxRows','37','分页预览 · 最多显示 37 条']
]){
  const open=[...initial,click(settings,n=>n.key===tab)]
  if(tab==='section-1')open.push({t:.85,type:'wheel',x:800,y:540,dy:-600})
  const page=run('settings',open)
  const typed=run('settings',[...open,click(page,n=>n.key===id,1.2),
    {t:1.35,type:'key',name:'Backspace'},
    ...Array.from(text,(text,i)=>({t:1.5+i*.15,type:'type',text})),
    {t:1.95,type:'type',text:'a中文 .+'}],undefined,2.2)
  assert.equal(typed.find(n=>n.key==='input'&&n.path.includes(id)).text,text)
  assert.ok(typed.some(n=>n.text===preview),id+' 点击后应能退格并连续键入 '+text)
  console.log(id,'typing OK')
}
{
  const open=[...initial,click(settings,n=>n.key==='section-1'),{t:.85,type:'wheel',x:800,y:540,dy:-1200}]
  const page=run('settings',open)
  const days=[...open,click(page,n=>n.key==='running-relativeDays',1.2),
    {t:1.3,type:'key',name:'Backspace'},{t:1.4,type:'key',name:'Backspace'},
    {t:1.5,type:'type',text:'1'},{t:1.55,type:'type',text:'e'},{t:1.6,type:'type',text:'7'}]
  for(const [dir,value] of [['up','18'],['down','16']]){
    const result=run('settings',[...days,click(page,n=>n.key==='running-relativeDays-'+dir,1.8)],undefined,2.2)
    assert.equal(result.find(n=>n.key==='input'&&n.path.includes('running-relativeDays')).text,value)
  }
  console.log('relativeDays typing and arrows OK')
}
{
  const open=[...initial,click(settings,n=>n.key==='section-4'),{t:.85,type:'wheel',x:800,y:540,dy:-850}]
  const page=run('settings',open)
  for(const id of ['recent-updatedDays','recent-createdDays']){
    const result=run('settings',[...open,click(page,n=>n.key===id,1.1),
      {t:1.2,type:'key',name:'Backspace'},{t:1.3,type:'type',text:'9'},
      {t:1.4,type:'type',text:'天'},{t:1.5,type:'type',text:'0'},
      click(page,n=>n.key===id+'-down',1.7)],undefined,2.2)
    assert.equal(result.find(n=>n.key==='input'&&n.path.includes(id)).text,'89')
  }
  console.log('updatedDays and createdDays typing and arrows OK')
}
for(const key of ['section-0','section-1','section-2','section-3','section-4','section-5','tab-icons','tab-nav']){
  const page=run('settings',[...initial,click(settings,n=>n.key===key)])
  assert.ok(page.some(n=>n.text?.startsWith('⌄')||n.text==='显示项目首字母'||n.text==='显示会话导航'),key)
  if(key==='tab-nav'){
    assert.ok(page.some(n=>n.key==='nav-distance'),'会话导航页包含距左侧会话框配置')
    const open=[...initial,click(settings,n=>n.key===key)]
    const stepped=run('settings',[...open,click(page,n=>n.key==='nav-distance-up',1.1)])
    assert.ok(stepped.some(n=>n.key==='nav-preview-distance'&&n.text==='7 px'),'上调距离立即更新预览')
  }
  if(key==='section-3'){
    assert.ok(page.some(n=>n.text==='分组标题 · 显示顺序'))
    assert.ok(page.some(n=>n.key==='move-projects-headerSummary-projects'))
    assert.ok(page.some(n=>n.key==='move-projects-headerSummary-sessions'))
  }
  if(key==='section-4'){
    const open=[...initial,click(settings,n=>n.key===key)]
    const close=[...open,click(page,n=>n.key===key,1.1)]
    const nextY=nodes=>nodes.find(n=>n.key==='section-5').rect[1]
    assert.ok(nextY(page)>nextY(settings))
    assert.equal(nextY(run('settings',open,undefined,.62)),nextY(page))
    assert.equal(nextY(run('settings',close,undefined,1.22)),nextY(settings))
  }
  if(key==='section-2'){
    const open=[...initial,click(settings,n=>n.key===key),click(page,n=>n.key==='color-unread-headerSummary-unread',.8)]
    const panel=run('settings',open)
    const preview=a=>a.find(n=>n.key==='picker-preview').fill
    assert.equal(preview(panel),'#f59e0bff')
    const picked=run('settings',[...open,click(panel,n=>n.key==='picker-sv',1.2)])
    assert.notEqual(preview(picked),preview(panel))
  }
  if(key==='tab-icons'&&page.some(n=>n.text==='编辑图标')){
    const dialog=run('settings',[...initial,click(settings,n=>n.key===key),click(page,n=>n.text==='编辑图标',0.75)])
    assert.ok(dialog.some(n=>n.text==='保存'))
    assert.equal(dialog.filter(n=>n.key?.startsWith('swatch-')).length,100)
    console.log('icon dialog OK')
  }
  console.log(key,'OK')
  if(key==='section-0'){
    const first=page.find(n=>n.key==='move-settings-order-running').rect
    const second=page.find(n=>n.key==='move-settings-order-unread').rect
    const drag=['move','down','move','move','up'].map((type,i)=>({type,t:1+i*.1,
      x:first[0]+15+Math.max(0,Math.min(i-1,2))*(second[0]-first[0])/2,y:first[1]+first[3]/2}))
    const moved=run('settings',[...initial,click(settings,n=>n.key===key),...drag])
    assert.ok(moved.find(n=>n.key==='move-settings-order-running').rect[0]>moved.find(n=>n.key==='move-settings-order-unread').rect[0],'settings drag')
  }
}
const sidebar=run('sidebar-sections-ends')
function checkRail(nodes){
  const [left]=nodes.find(n=>n.key?.startsWith('question-msg')).rect
  const [x,,width]=nodes.find(n=>n.key==='sidebar').rect
  assert.equal(left-x-width,6,'横杆起点距侧栏外边缘 6 px')
}
checkRail(sidebar)
const resize=['move','down','move','move','up'].map((type,i)=>({
  type,t:.5+i*.1,x:[244,244,410,560,560][i],y:340
}))
const events=[...resize]
for(const [i,x] of [560,620,350].entries()){
  if(i){
    const start=events.at(-1).x
    events.push(...resize.map((e,j)=>({...e,t:e.t+i*1.1,x:[start,start,(start+x)/2,x,x][j]})))
  }
  const dragged=run('sidebar-sections-ends',events,undefined,1.9+i*1.1)
  assert.equal(dragged.find(n=>n.key==='sidebar').rect[2],x+4)
  checkRail(dragged)
}
console.log('sidebar resize right and left OK')
// 虚拟列表仅挂载可视区附近的行，分段检查标题。
const pages=[sidebar,...[950,5000].map(dy=>run('sidebar-sections-ends',[{type:'wheel',t:.3,x:80,y:300,dy:-dy}]))]
for(const name of ['项目','最近','运行中','未读','对话'])assert.ok(pages.some(page=>page.some(n=>n.text===name)),name)
const scrollEvents=scrollIntoView(sidebar,n=>n.label==='项目 · 批量选择')
const scrolled=run('sidebar-sections-ends',scrollEvents)
const batch=click(scrolled,n=>n.label==='项目 · 批量选择')
const enterBatch=[...scrollEvents,{...batch,t:0.45,type:'move'},batch]
const selection=run('sidebar-sections-ends',enterBatch)
assert.ok(selection.some(n=>n.text==='退出'))
const countRect=selection.find(n=>n.text==='项目 · 已选 0 个会话').rect
const exitRect=selection.find(n=>n.text==='退出').rect
assert.equal(selection.find(n=>n.key==='batch-toolbar').focused,false,'整块工具栏不显示焦点框')
assert.equal(selection.find(n=>n.key==='batch-exit').focusVisible,false,'鼠标进入批量选择时退出按钮无蓝框')
assert.ok(exitRect[1]>=countRect[1]+countRect[3],'退出单独占第二行')
assert.ok(Math.abs(exitRect[0]-countRect[0])<1,'退出文字与分组名左对齐')
assert.ok(exitRect[1]+exitRect[3]<=selection.find(n=>n.key==='sidebar-scroll').rect[1])
const viaExit=run('sidebar-sections-ends',[...enterBatch,click(selection,n=>n.text==='退出',2)],undefined,2.5)
assert.ok(viaExit.some(n=>n.key==='sidebar-search'))
assert.ok(!selection.some(n=>n.text==='全选'))
const selectRow=click(selection,n=>n.key?.includes(':project:')&&n.key.includes('-local:')&&n.rect[1]>selection.find(x=>x.key==='sidebar-scroll').rect[1],2)
const selected=run('sidebar-sections-ends',[...enterBatch,selectRow],undefined,2.4)
assert.ok(selected.some(n=>n.text==='项目 · 已选 1 个会话'))
const openBatchMenu=[...enterBatch,selectRow,...['down','up'].map((type,i)=>({
  ...selectRow,type,t:2.4+i*.1,button:'secondary',y:selectRow.y+42
}))]
const menu=run('sidebar-sections-ends',openBatchMenu,undefined,2.9)
for(const title of ['项目 · 已选 1 个会话','全选','标为已读','标为未读','归档','删除'])
  assert.ok(menu.some(n=>n.text===title),title)
const allSelected=run('sidebar-sections-ends',[...openBatchMenu,click(menu,n=>n.text==='全选',3.1)],undefined,3.7)
assert.ok(allSelected.some(n=>n.text==='项目 · 已选 15 个会话'))
const dismiss=run('sidebar-sections-ends',[...openBatchMenu,{t:3.1,type:'key',name:'Escape'},{t:3.5,type:'key',name:'Escape'}],undefined,4)
assert.ok(dismiss.some(n=>n.key==='sidebar-search'))
for(const events of [enterBatch,[...enterBatch,selectRow]]){
  const exited=run('sidebar-sections-ends',[...events,{t:2.4,type:'key',name:'Escape'}],undefined,2.9)
  assert.ok(exited.some(n=>n.key==='sidebar-search'),'Esc 退出批量模式，事件数 '+events.length)
}
console.log('sidebar, batch OK')
const session=run('session')
checkRail(session)
const first=click(session,n=>n.key?.startsWith('question-msg')&&n.label?.startsWith('第 1 问'))
const jumped=run('session',[first])
assert.ok(jumped.some(n=>n.label?.startsWith('第 1 问')&&n.rect[2]>40))
console.log('timeline OK')
const review=run('session',[click(session,n=>n.key==='side-toggle')])
assert.ok(review.find(n=>n.key==='timeline-area').rect[2]<1200)
checkRail(review)
{
  const scene='sidebar-sections-ends',size='2200x900'
  const events=[click(run(scene,[],size),n=>n.key==='side-toggle')]
  let page=run(scene,events,size)
  checkRail(page)
  for(const [i,key] of ['side-resize','sidebar'].entries()){
    const [left,,width]=page.find(n=>n.key===key).rect
    const start=left+width-4
    events.push(...['move','down','move','move','up'].map((type,j)=>({
      type,t:1+i*1.6+j*.1,x:j<2?start:start+180,y:340
    })))
    page=run(scene,events,size,2.5+i*1.6)
    assert.equal(page.find(n=>n.key==='timeline-area').rect[0],i?428:248)
    if(!i)assert.equal(page.find(n=>n.key==='side-resize').rect[0],left+180,'测量后恢复用户调整的审查区宽度')
    checkRail(page)
  }
  events.push(click(page,n=>n.key==='side-toggle',4.3))
  checkRail(run(scene,events,size,5.4))
}
assert.ok(!run('session',[],'1060x650').some(n=>n.key?.startsWith('question-msg')))
const typing=run('session',[click(session,n=>n.key==='prompt'),{t:.7,type:'type',text:'line one\nline two'}])
assert.ok(typing.find(n=>n.key?.startsWith('question-msg')).rect[1]<first.y-60,'typing reserves room')
console.log('review, resize, composer OK')
fs.rmSync(folder,{recursive:true,force:true})
