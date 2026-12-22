// Replay real pointer and text input against Desktop fixtures only.
const fs=require('node:fs'),path=require('node:path'),os=require('node:os')
const {spawnSync}=require('node:child_process')
const assert=require('node:assert/strict')
const exe=process.env.OPENCODE_DESKTOP||path.join(process.env.LOCALAPPDATA,'Programs/@opencode-aidesktop/opencode-desktop.exe')
const folder=fs.mkdtempSync(path.join(os.tmpdir(),'sidebar-replay-'))
function run(events=[],size='1440x900'){
  const script=path.join(folder,'events.json'),tree=path.join(folder,'tree.json')
  fs.writeFileSync(script,JSON.stringify(events))
  const r=spawnSync(exe,['--scene','sidebar-sections-ends','--plugin-dir',path.resolve(__dirname,'../project-groups'),
    '--script',script,'--size',size,'--tree',tree,'--at','1.9'],{encoding:'utf8',timeout:20000})
  assert.equal(r.status,0,r.stderr)
  assert.doesNotMatch(r.stderr,/plugin project-groups:/i)
  return JSON.parse(fs.readFileSync(tree,'utf8')).elements
}
// section 区之外还有原生侧栏元素可能同名（如未读徽标），只在插件 section 子树内解析。
const inFooter=n=>n.path&&n.path.includes('plugin-sidebar-sections')
const rect=(nodes,key)=>nodes.filter(n=>n.key===key&&inFooter(n))[0]?.rect
// 插件分组在自己的原生滚动容器里，交互前先把目标滚进可视区。
function scrollEvents(nodes,keys){
  const viewport=nodes.find(n=>n.key==='sidebar-scroll')
  assert.ok(viewport?.rect[3]>0,'插件滚动区必须有实际高度')
  const [vx,,vw,vh]=viewport.rect
  const mid=keys.reduce((s,k)=>{const r=rect(nodes,k);return r?s+r[1]+r[3]/2:s},0)/keys.length
  if(!mid)return []
  const dy=Math.round(vyOf(viewport)-mid)
  return dy?[{t:0.15,type:'wheel',x:vx+vw/2,y:viewport.rect[1]+vh/2,dy}]:[]
}
const vyOf=viewport=>viewport.rect[1]+viewport.rect[3]/2
function drag(nodes,key,dy){
  const [x,y,w,h]=rect(nodes,key)
  return ['move','down','move','move','move','up'].map((type,i)=>({
    type,t:.2+i*.18,x:x+w/2,y:y+h/2+dy*Math.max(0,i-1)/4
  }))
}
try{
  const base=run()
  const running=base.filter(n=>inFooter(n)&&n.path.includes('running-local:'))
  const icon=running.find(n=>n.key==='session-status-running')
  const sessionTitle=running.find(n=>n.text)
  assert.ok(icon&&icon.rect[0]+icon.rect[2]<sessionTitle.rect[0]&&Math.abs(vyOf(icon)-vyOf(sessionTitle))<1,'状态图标位于会话标题左侧并垂直居中')
  const header=base.filter(n=>inFooter(n)&&n.path.includes('projects/'))
  const title=header.find(n=>n.text==='项目')
  const summary=header.find(n=>n.text==='2'||n.text==='2 运行中')
  assert.ok(summary&&Math.abs(vyOf(summary)-vyOf(title))<1,'汇总和标题同一行')
  assert.ok(summary.rect[0]>title.rect[0]&&summary.rect[0]-title.rect[0]<60,'汇总紧跟标题')
  assert.ok(header.every(n=>!n.text||Math.abs(vyOf(n)-vyOf(title))<1),'窄侧栏不换行')
  const wide=run(['move','down','move','move','up'].map((type,i)=>({
    type,t:.5+i*.1,x:i<2?244:504,y:340
  })))
  const wideHeader=wide.filter(n=>inFooter(n)&&n.path.includes('projects/'))
  const full=wideHeader.filter(n=>n.path.includes('inline-summary')&&n.text)
  assert.ok(full.some(n=>n.text==='2 运行中'),'拖宽后恢复运行中文字')
  assert.ok(full.some(n=>n.text.endsWith(' 会话')),'拖宽后显示会话总数')
  assert.ok(!full.some(n=>n.text==='…'))
  assert.ok(full.every(n=>n.rect[0]+n.rect[2]<=rect(wide,'options-projects')[0]))
  for(const [size,start] of [['1440x900',base],['1060x650',run([],'1060x650')]]){
    assert.equal(start.find(n=>n.key==='sidebar-list').rect[3],0,'隐藏原生项目区 '+size)
    assert.ok(start.find(n=>n.key==='home').rect[3]>0)
    const [vx,vy0,vw,vh0]=rect(start,'sidebar-scroll')
    const bottom=run([{type:'wheel',t:.3,x:vx+vw/2,y:vy0+vh0/2,dy:-5000}],size)
    const [,vy,,vh]=rect(bottom,'sidebar-scroll')
    const [,cy,,ch]=rect(bottom,'chats')
    const [,sy,,sh]=bottom.find(n=>n.key==='sidebar-contents').rect
    assert.ok(vy+vh<=sy+sh,'滚动区不超出侧栏 '+size)
    assert.ok((!rect(start,'chats')||rect(start,'chats')[1]>vy+vh)&&cy>=vy&&cy+ch<=vy+vh,'滚轮能到达末尾对话分组')
    const dragged=run(drag(start,'sidebar-thumb',vh0-rect(start,'sidebar-thumb')[3]),size)
    assert.ok(rect(dragged,'chats')[1]+ch<=vy+vh,'拖动滑块到达末尾')
    assert.deepEqual(rect(dragged,'sidebar-toolbar'),rect(start,'sidebar-toolbar'))
    assert.ok(rect(dragged,'sidebar-thumb')[1]>rect(start,'sidebar-thumb')[1])
  }
  const resized=run(drag(base,'sidebar-resize',-120))
  const wheel={type:'wheel',t:.1,x:80,y:330,dy:-260}
  const projectPage=run([wheel])
  const source=projectPage.find(n=>n.key?.startsWith('local:project:')&&n.key.includes('-local:'))
  const target=projectPage.filter(n=>n.key?.startsWith('local:project:')&&!n.key.includes('-local:'))[1]
  const menu=run([wheel,...['down','up'].map((type,i)=>({
    type,button:'secondary',t:.7+i*.1,x:target.rect[0]+65,y:vyOf(target)
  }))])
  for(const text of ['文件资源管理器','复制路径'])assert.ok(menu.some(n=>n.text===text),text)
  assert.deepEqual(rect(menu,source.key),source.rect,'项目右键不折叠列表')
  const cross=drag(projectPage,source.key,vyOf(target)-vyOf(source)).map(e=>({...e,t:e.t+.3}))
  const prompt=run([wheel,...cross])
  assert.ok(prompt.some(n=>n.text==='移动会话'),'拖到另一个项目时先确认工作目录')
  const startY=vyOf(base.find(n=>n.key?.startsWith('running-local:')))
  const [,scrollTop,,scrollHeight]=rect(base,'sidebar-scroll')
  const endY=scrollTop+scrollHeight-6
  const edge=run([{type:'down',t:.1,x:100,y:startY},{type:'move',t:.2,x:100,y:endY},{type:'up',t:1.7,x:100,y:endY}])
  assert.ok(rect(edge,'sidebar-thumb')[1]>rect(base,'sidebar-thumb')[1],'会话拖到边缘自动滚动')
  assert.equal(rect(resized,'sidebar-scroll')[3],rect(base,'sidebar-scroll')[3]-120)
  assert.ok(resized.find(n=>n.key==='sidebar-list').rect[3]>0,'上拖分隔条恢复原生项目区')
  assert.ok(rect(base,'sidebar-search-icon'),'搜索框前显示放大镜图标')
  assert.ok(!base.some(n=>n.key==='search-⌄'),'不再显示搜索范围切换按钮')
  const [x,y,w,h]=rect(base,'sidebar-search')
  const typing=[{t:.2,type:'click',x:x+w/2,y:y+h/2},{t:.4,type:'type',text:'fla'},{t:1.1,type:'type',text:'ky'}]
  const results=run(typing)
  assert.equal(results.filter(n=>inFooter(n)&&['filter-clear','search-×'].includes(n.key)).length,1,'只显示一个清除入口')
  const [cx,cy,cw,ch]=rect(results,'search-×')||[]
  assert.ok(cw>0&&ch>0,'搜索后出现清除按钮')
  const reset=run([...typing,{t:1.23,type:'click',x:cx+cw/2,y:cy+ch/2}])
  assert.ok(rect(reset,'running')&&!rect(reset,'search-×'),'点击清除恢复侧栏')
  const matches=results.filter(n=>n.key?.startsWith('recent-local:'))
  const bottomResults=run([...typing,{type:'wheel',t:1.35,x:85,y:325,dy:-2500}])
  for(const name of ['running','projects','recent','unread','chats'])assert.ok(rect(results,name)||rect(bottomResults,name),name)
  const query=results.find(n=>n.key==='sidebar-search')?.text
  console.log('search width',w,'query',query,'results',matches.length)
  const pairs=[['running','unread'],...['running-local:','local:project:'].map(prefix=>
    base.filter(n=>n.key?.startsWith(prefix)&&!(prefix==='local:project:'&&n.key.includes('-local:'))).slice(0,2).map(n=>n.key))]
  const [ul,ut,,uh]=rect(base,'unread'),[rl,rt,,rh]=rect(base,'running')
  const dragStart=ut+uh*.4,dragEnd=rt+rh*.5
  const midEvents=['move','down','move','move','move'].map((type,i)=>({t:.15+i*.12,type,x:ul+40,
    y:dragStart+(dragEnd-dragStart)*Math.max(0,(i-1)/3)}))
  const mid=run(midEvents)
  const ghost=mid.find(n=>n.key==='drag-preview')
  assert.ok(ghost,'drag preview visible while pointer held')
  assert.ok(mid.some(n=>n.key==='insert-before'||n.key==='insert-after'),'insertion marker visible')
  assert.ok(ghost.rect[1]<rect(base,'unread')[1]-20&&ghost.rect[3]===uh,'preview follows pointer')
  const failures=[]
  for(const [a,b] of pairs){
    const wheel=scrollEvents(base,[a,b])
    const pre=wheel.length?run(wheel):base
    const [left,top,,height]=rect(pre,a),[,target,,th]=rect(pre,b)
    const start=top+height*.4,end=target+th*.5
    const events=['move','down','move','move','move','move','up'].map((type,i)=>({
      t:.15+i*.12,type,x:left+40,y:start+(end-start)*Math.min(1,Math.max(0,(i-1)/4))
    }))
    const result=run([...wheel,...events])
    const first=rect(result,a)?.[1],second=rect(result,b)?.[1]
    console.log('drag',first,second)
    if(!(first>second))failures.push(a)
  }
  const folded=run([{t:.4,type:'click',x:50,y:rect(base,'running')[1]+18}])
  console.log('fold',rect(folded,'unread'))
  assert.ok(rect(folded,'unread')[1]<rect(base,'unread')[1])
  assert.deepEqual(failures,[])
  assert.ok(matches.length&&query==='flaky')
  assert.ok(w>=120)
  const cleared=run([...typing,{t:1.23,type:'key',name:'Escape'}])
  assert.ok(rect(cleared,'running'),'Esc restores sidebar')
  assert.ok(!base.some(n=>n.text==='　　暂无会话'&&inFooter(n)),'默认隐藏无会话的项目')
  const [left,top]=rect(base,pairs[1][0])
  const opened=run([{t:.3,type:'click',x:left+55,y:top+12}])
  assert.ok(opened.some(n=>n.key==='session-body-'+pairs[1][0].split(':')[1]))
  console.log('clear, empty state, session click OK')
}finally{fs.rmSync(folder,{recursive:true,force:true})}
