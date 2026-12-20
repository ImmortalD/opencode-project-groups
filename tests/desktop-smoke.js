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
for(const key of ['section-0','section-1','section-2','section-3','section-4','section-5','tab-icons','tab-nav']){
  const page=run('settings',[...initial,click(settings,n=>n.key===key)])
  assert.ok(page.some(n=>n.text?.startsWith('⌄')||n.text==='显示项目首字母'||n.text==='显示会话导航'),key)
  if(key==='tab-nav')assert.ok(page.some(n=>n.key==='nav-distance'),'会话导航页包含距左侧会话框配置')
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
// 虚拟列表仅挂载可视区附近的行，分段检查标题。
const pages=[sidebar,...[950,5000].map(dy=>run('sidebar-sections-ends',[{type:'wheel',t:.3,x:80,y:300,dy:-dy}]))]
for(const name of ['项目','最近','运行中','未读','对话'])assert.ok(pages.some(page=>page.some(n=>n.text===name)),name)
const scrollEvents=scrollIntoView(sidebar,n=>n.label==='项目 · 批量选择')
const scrolled=run('sidebar-sections-ends',scrollEvents)
const batch=click(scrolled,n=>n.label==='项目 · 批量选择')
const selection=run('sidebar-sections-ends',[...scrollEvents,{...batch,t:0.45,type:'move'},batch])
assert.ok(selection.some(n=>n.text==='全选'))
console.log('sidebar, batch OK')
const session=run('session')
const first=click(session,n=>n.key?.startsWith('question-msg')&&n.label?.startsWith('第 1 问'))
const jumped=run('session',[first])
assert.ok(jumped.some(n=>n.label?.startsWith('第 1 问')&&n.rect[2]>40))
console.log('timeline OK')
const review=run('session',[click(session,n=>n.key==='side-toggle')])
assert.ok(review.find(n=>n.key==='timeline-area').rect[2]<1200)
assert.ok(!review.some(n=>n.key?.startsWith('question-msg')),'review covers the rail gutter')
assert.ok(!run('session',[],'1060x650').some(n=>n.key?.startsWith('question-msg')))
const typing=run('session',[click(session,n=>n.key==='prompt'),{t:.7,type:'type',text:'line one\nline two'}])
assert.ok(typing.find(n=>n.key?.startsWith('question-msg')).rect[1]<first.y-60,'typing reserves room')
console.log('review, resize, composer OK')
fs.rmSync(folder,{recursive:true,force:true})
