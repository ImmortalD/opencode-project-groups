const test=require('node:test'),assert=require('node:assert/strict')
const {fixture}=require('./fixture')
const {questions}=require('../project-groups/navigation')
const {railBounds,sidebarWidth,sidebarHeight,observeLayout,inferSidebarWidth,chooseSidebarModel}=require('../project-groups/geometry')

const sample={
  sidebar:{x:0,y:0,width:240,height:800},
  sidebarContent:{x:12,y:48,width:216,height:742},
  sidebarSections:{x:12,y:64,width:216,height:200},
  sessionHeader:{x:280,y:40,width:920,height:48},
  timelineViewport:{x:280,y:88,width:920,height:592},
  timelineFrame:{x:280,y:88,width:920,height:592},
  timelineContent:{x:380,y:100,width:720,height:580},
  composer:{x:300,y:700,width:800,height:48},
  composerDock:{x:280,y:680,width:920,height:120}
}

function overlayFixture(extra={}){
  return fixture({bounds:sample,...extra,beforeInit(s){
    s.Sessions.Routed=()=>({id:'a',serverId:'local'})
    s.Timeline.Turns=()=>[{role:'user',messageId:'q1',text:'hi'}]
    s.Timeline.ActiveMessage=()=>'q1'
    extra.beforeInit?.(s)
  }})
}

test('横杆在非会话路由早退前仍订阅重绘信号',async()=>{
  let reads=0
  const app=fixture({onSignalVersionRead:()=>reads++,beforeInit:s=>{
    s.App.Route=()=>({kind:'home'})
    s.Sessions.Routed=()=>null
  }})
  await app.ready
  const before=reads
  assert.deepEqual(app.render('window.overlay',{width:1532,height:640}),[])
  assert.ok(reads>before)
})

test('横杆使用宿主逻辑矩形并响应BoundsChanged',async()=>{
  const app=overlayFixture()
  await app.ready
  const rail=()=>app.render('window.overlay',{width:1200,height:800}).find(n=>n.key==='question-rail')
  const first=rail()
  assert.equal(first.pin.left,260)
  assert.equal(first.pin.top,96)
  assert.equal(first.pin.bottom,130)
  assert.equal(first.w,72)
  app.setBounds('sidebarContent',{x:24,y:48,width:216,height:742})
  assert.equal(rail().pin.left,272)
  app.setBounds('sidebarContent',{x:12,y:48,width:216,height:742})
  assert.equal(rail().pin.left,260)
})

test('布局快照缓存并由BoundsChanged失效',async()=>{
  const app=overlayFixture()
  const read=app.services.Layout.Bounds
  let reads=0
  app.services.Layout.Bounds=region=>{reads++;return read(region)}
  await app.ready
  const rail=()=>app.render('window.overlay',{width:1200,height:800}).find(n=>n.key==='question-rail')
  assert.equal(rail().pin.left,260)
  const first=reads
  assert.ok(first>0)
  rail()
  assert.equal(reads,first,'同一布局版本不重复读取宿主边界')
  app.setBounds('sidebarContent',{x:24,y:48,width:216,height:742})
  assert.equal(rail().pin.left,272)
  assert.equal(reads,first*2)
})

test('时间轴连续更新合并为一次重绘，导航不订阅输入框变化',async()=>{
  const app=overlayFixture({beforeInit:s=>{
    s.Composer={
      TextChanged:{Connect:()=>{throw Error('不应订阅输入框内容')}},
      FocusChanged:{Connect:()=>{throw Error('不应订阅输入框焦点')}}
    }
  }})
  await app.ready
  const before=app.pendingDelays()
  app.services.Timeline.Changed.Fire()
  app.services.Timeline.Changed.Fire()
  app.services.Timeline.Changed.Fire()
  assert.equal(app.pendingDelays()-before,1)
})

test('缺少必需边界时不渲染横杆',async()=>{
  const app=overlayFixture()
  await app.ready
  app.clearBounds('timelineContent')
  assert.equal(app.render('window.overlay',{width:1200,height:800}).find(n=>n.key==='question-rail'),undefined)
  app.setBounds('timelineContent',sample.timelineContent)
  assert.ok(app.render('window.overlay',{width:1200,height:800}).find(n=>n.key==='question-rail'))
  app.clearBounds('composerDock')
  assert.equal(app.render('window.overlay',{width:1200,height:800}).find(n=>n.key==='question-rail'),undefined)
})

test('边界不可用时不保留旧横杆位置',async()=>{
  const app=overlayFixture()
  await app.ready
  const rail=()=>app.render('window.overlay',{width:1200,height:800}).find(n=>n.key==='question-rail')
  assert.equal(rail().pin.left,260)
  app.clearBounds('sessionHeader')
  assert.equal(rail(),undefined)
  app.setBounds('sessionHeader',sample.sessionHeader)
  assert.equal(rail().pin.left,260)
  assert.equal(rail().pin.top,96)
})

test('会话切换清除旧边界并隐藏旧横杆',async()=>{
  const app=overlayFixture()
  await app.ready
  const rail=()=>app.render('window.overlay',{width:1200,height:800}).find(n=>n.key==='question-rail')
  assert.ok(rail())
  for(const region of ['sessionHeader','timelineViewport','timelineFrame','timelineContent','composer','composerDock'])app.clearBounds(region)
  app.services.Sessions.Routed=()=>({id:'b',serverId:'local'})
  app.services.Sessions.RoutedChanged.Fire()
  assert.equal(rail(),undefined)
  app.setBounds('sessionHeader',sample.sessionHeader)
  app.setBounds('timelineViewport',sample.timelineViewport)
  app.setBounds('timelineFrame',sample.timelineFrame)
  app.setBounds('timelineContent',sample.timelineContent)
  app.setBounds('composer',sample.composer)
  app.setBounds('composerDock',sample.composerDock)
  assert.ok(rail())
})

test('缺少布局边界 API 时使用默认布局，不启动进程或脚本',async()=>{
  assert.equal(observeLayout({svc:()=>({Narrow:()=>false})},()=>{}),null)
  let spawned=0
  const app=fixture({beforeInit:s=>{
    delete s.Layout.Bounds
    s.Process={Spawn:()=>{spawned++;throw Error('不应启动进程')}}
  }})
  await app.ready
  assert.deepEqual(app.render('window.overlay',{width:1200,height:800}),[])
  assert.ok(app.render('sidebar.section').some(n=>n.key==='sidebar-scroll'))
  assert.equal(spawned,0)
})

test('宿主逻辑矩形计算横杆、侧栏宽度与高度',()=>{
  assert.equal(railBounds(sample,1200,800,72,32).left,260)
  assert.equal(railBounds(sample,1200,800,72,0).left,228)
  assert.equal(railBounds(sample,1200,800,72,64).left,292)
  assert.equal(sidebarWidth(sample),240)
  assert.equal(sidebarHeight(sample),716)
  const missing={...sample}
  delete missing.sidebarSections
  assert.equal(sidebarHeight(missing),null)
  const noHeader={...sample}
  delete noHeader.sessionHeader
  assert.equal(railBounds(noHeader,1200,800),null)
  const invalid={...sample,sidebarContent:{x:12,y:48,width:Number.NaN,height:742}}
  assert.equal(railBounds(invalid,1200,800),null)
})

test('兼容导航由SideWidth推算侧栏宽度并处理拖动分桶',()=>{
  assert.equal(inferSidebarWidth(1532,668,null,true),240)
  assert.equal(inferSidebarWidth(1532,540,null,true),368)
  assert.equal(inferSidebarWidth(1532,640,240,false),240)
  assert.equal(inferSidebarWidth(1532,640,240,true),268)
  assert.equal(inferSidebarWidth(1532,0,240,true),null)
})

test('兼容导航区分默认与已拖动会话宽度',()=>{
  const model=chooseSidebarModel(1670.67,963.33,null)
  assert.equal(model.chatWidth,400)
  assert.ok(Math.abs(model.width-283.33)<=0.5)
  const fresh=chooseSidebarModel(1670.67,806.67,null)
  assert.equal(fresh.chatWidth,600)
  assert.ok(Math.abs(fresh.width-240)<=0.5)
  assert.ok(Math.abs(chooseSidebarModel(1670.67,963.33,400).width-283.33)<=0.5)
})

test('兼容导航通过ResizeSide探测并恢复会话栏后确定侧栏宽度',async()=>{
  const W=1670.67,S=489.33
  let stored=600,side=0
  const clamp=(x,lo,hi)=>Math.max(lo,Math.min(x,hi))
  const recompute=()=>{const avail=Math.max(0,W-S-24);side=avail-clamp(stored,400,Math.max(400,avail-320))}
  recompute()
  const app=overlayFixture({beforeInit:s=>{
    delete s.Layout.Bounds
    s.Layout.SideWidth=()=>side
    s.Layout.ResizeSide=w=>{const avail=Math.max(0,W-S-24);stored=clamp(avail-w,400,Math.max(400,avail-320));recompute()}
  }})
  await app.ready
  const rail=()=>app.render('window.overlay',{width:W,height:1268}).find(n=>n.key==='question-rail')
  rail()
  await app.tick()
  rail()
  await app.tick()
  const final=rail()
  assert.equal(final.pin.left,537)
  await app.tick()
  assert.ok(app.prefs().layoutSidebarLayout)
  assert.equal(app.prefs().layoutSidebarLayout.chatWidth,600)
})

test('无Layout.Bounds时问题导航跟随SideWidth变化',async()=>{
  let side=668
  const app=overlayFixture({beforeInit:s=>{
    delete s.Layout.Bounds
    s.Layout.SideWidth=()=>side
  }})
  await app.ready
  const rail=()=>app.render('window.overlay',{width:1532,height:600}).find(n=>n.key==='question-rail')
  assert.equal(rail().pin.left,288)
  side=540
  assert.equal(rail().pin.left,416)
  assert.ok(app.slots['window.right'])
})

test('无Layout.Bounds时问题导航使用窗口尺寸回退定位',async()=>{
  const app=overlayFixture({beforeInit:s=>{delete s.Layout.Bounds}})
  await app.ready
  const rail=app.render('window.overlay',{width:1532,height:600}).find(n=>n.key==='question-rail')
  assert.ok(rail)
  assert.equal(rail.pin.left,300)
  assert.equal(rail.pin.top,94)
  assert.equal(rail.pin.bottom,150)
  assert.equal(app.render('window.overlay',{width:1200,height:600}).find(n=>n.key==='question-rail'),undefined)
})

test('导航距离可配置，逻辑点间距影响横杆位置与正文避让',()=>{
  assert.equal(railBounds(sample,1200,800,72,32).left,260)
  assert.equal(railBounds(sample,1200,800,72,0).left,228)
  assert.equal(railBounds(sample,1200,800,72,68).left,296)
  assert.equal(railBounds(sample,1200,800,120,500),null)
  const tight={...sample,sidebarContent:{x:280,y:48,width:216,height:742}}
  assert.equal(railBounds(tight,1200,800,72,32),null)
})

test('会话导航距左侧会话框可在设置中填写px，保存后横向重排并更新预览',async()=>{
  let promptArgs,reply='64'
  const notes=[]
  const a=overlayFixture({beforeInit(s){
    s.Dialog.PromptAsync=async args=>{promptArgs=args;return reply}
    s.Toast.Show=args=>notes.push(args.title)
  }})
  await a.ready
  const rail=()=>a.render('window.overlay',{width:1200,height:800}).find(n=>n.key==='question-rail')
  assert.equal(rail().pin.left,260)
  const settings=()=>a.render('groups')
  settings().find(n=>n.kind==='tabs').onChange({value:'nav'})
  const field=()=>settings().find(n=>n.key==='nav-distance')
  const previewGap=()=>settings().find(n=>n.key==='nav-preview-gap').w
  const previewValue=()=>settings().find(n=>n.key==='nav-preview-distance').text
  assert.equal(field().kind,'button')
  assert.equal(field().text,'32 px')
  assert.ok(settings().some(n=>n.text==='会话框'))
  assert.equal(previewGap(),16)
  assert.equal(previewValue(),'32 px')
  await field().onPress()
  assert.equal(promptArgs.initial,'32')
  assert.match(promptArgs.title,/px/)
  assert.equal(a.prefs().nav.distance,64)
  assert.equal(field().text,'64 px')
  assert.equal(rail().pin.left,292)
  assert.equal(previewGap(),32)
  assert.equal(previewValue(),'64 px')
  reply='0'
  await field().onPress()
  assert.equal(a.prefs().nav.distance,0)
  assert.equal(field().text,'0 px')
  assert.equal(rail().pin.left,228)
  assert.equal(previewGap(),0)
  assert.equal(previewValue(),'0 px')
  for(const bad of ['1000','12.5','','abc','-1']){
    reply=bad
    await field().onPress()
    assert.equal(a.prefs().nav.distance,0)
    assert.match(notes.at(-1),/0.*999/)
    assert.equal(previewGap(),0)
    assert.equal(previewValue(),'0 px')
  }
  reply='999'
  await field().onPress()
  assert.equal(a.prefs().nav.distance,999)
  assert.equal(previewGap(),500)
  assert.equal(previewValue(),'999 px')
  assert.equal(rail(),undefined)
  reply='32'
  await field().onPress()
  assert.equal(a.prefs().nav.distance,32)
  assert.equal(rail().pin.left,260)
  assert.equal(previewGap(),16)
  reply=null
  await field().onPress()
  assert.equal(a.prefs().nav.distance,32)
  assert.equal(previewGap(),16)
  assert.equal(previewValue(),'32 px')
})

test('侧栏分组挂在 section 槽位，有测量时输出有界的原生滚动容器',async()=>{
  const a=fixture()
  await a.ready
  assert.ok(a.slots['sidebar.section'],'slot anchored at sidebar.section')
  const initial=a.render('sidebar.section')
  assert.ok(initial.find(n=>n.key==='sidebar-scroll'))
  a.setBounds('sidebar',{x:0,y:0,width:240,height:800})
  a.setBounds('sidebarContent',{x:11,y:48,width:238,height:939})
  a.setBounds('sidebarSections',{x:11,y:120,width:238,height:100})
  const nodes=a.render('sidebar.section')
  const scroll=nodes.find(n=>n.key==='sidebar-scroll')
  assert.ok(scroll,'sidebar-scroll container rendered')
  assert.equal(scroll.scrollY,true)
  assert.equal(scroll.clip,true)
  assert.equal(scroll.minH,0)
  assert.equal(scroll.h+nodes.find(n=>n.key==='sidebar-toolbar').h+nodes.find(n=>n.key==='sidebar-resize').h,
    Math.round(857*.75),'默认使用可用高度的四分之三，包含固定搜索栏及拖动条')
  assert.ok(nodes.some(n=>n.key==='sidebar-content'),'inner content preserved')
  a.clearBounds('sidebarSections')
  assert.ok(a.render('sidebar.section').some(n=>n.key==='sidebar-scroll'),'缺少边界时回退默认高度')
  a.setBounds('sidebarSections',{x:11,y:120,width:238,height:100})
  assert.ok(a.render('sidebar.section').some(n=>n.key==='sidebar-scroll'))
})

test('测量只驱动横杆，分组始终渲染在 section 插槽',async()=>{
  const a=overlayFixture()
  await a.ready
  assert.ok(a.render('sidebar.section').some(n=>n.text==='最近'))
  const rail=()=>a.render('window.overlay',{width:1200,height:800}).find(n=>n.key==='question-rail')
  assert.equal(rail().pin.left,260)
  assert.equal(rail().pl??0,0)
  a.setBounds('sidebarContent',{x:72,y:48,width:216,height:742})
  assert.equal(rail().pin.left,320)
  a.setBounds('composerDock',{x:280,y:660,width:920,height:120})
  assert.equal(rail().pin.bottom,150)
  a.clearBounds('timelineContent')
  assert.equal(rail(),undefined)
  assert.ok(a.render('sidebar.section').some(n=>n.text==='最近'))
})

test('外部侧栏布局变化会使缓存的导航位置重新计算',async()=>{
  const a=overlayFixture({cacheMemo:true})
  await a.ready
  const first=a.render('window.overlay',{width:1200,height:800}).find(n=>n.key==='question-rail')
  a.setBounds('sidebarContent',{x:72,y:48,width:216,height:742})
  const second=a.render('window.overlay',{width:1200,height:800}).find(n=>n.key==='question-rail')
  assert.notEqual(second.pin.left,first.pin.left)
  assert.equal(second.pin.left,320)
})

test('侧栏 live-only 拖动期间导航按宿主矩形实时跟随，松手回到实测边界',async()=>{
  const a=overlayFixture({cacheMemo:true})
  await a.ready
  const rail=()=>a.render('window.overlay',{width:1200,height:800}).find(n=>n.key==='question-rail')
  const start=rail()
  a.setBounds('sidebarContent',{x:12,y:48,width:248,height:742})
  const moving=rail()
  assert.equal(moving.pin.left-start.pin.left,32)
  a.setBounds('sidebarContent',{x:12,y:48,width:216,height:742})
  const released=rail()
  assert.equal(released.pin.left,start.pin.left)
})

const turns=Array.from({length:16},(_,i)=>[
  {role:'user',messageId:'q'+i,text:'问'+i},
  {role:'assistant',messageId:'a'+i,text:'答'+i,completed:true}
]).flat()
test('16 轮回答只归属最近提问',()=>{
  const rows=questions(turns)
  assert.equal(rows.length,16)
  assert.equal(rows[1].answer,'答1')
  assert.deepEqual(rows[2].ids,['q2','a2'])
})
test('分页和旧悬停回调校验完整服务器身份',async()=>{
  const many=Array.from({length:60},(_,i)=>[
    {role:'user',messageId:'q'+i,text:'问'+i},
    {role:'assistant',messageId:'a'+i,text:'答'+i,completed:true}
  ]).flat()
  const app=fixture()
  await app.ready
  const {Sessions,Timeline}=app.services
  let server='local',active='a10',jump=null
  Sessions.Routed=()=>({id:'a',serverId:server})
  Timeline.Turns=()=>many
  Timeline.ActiveMessage=()=>active
  Timeline.ScrollToMessage=(...args)=>{jump=args;return true}
  const rail=()=>app.render('window.overlay',{width:1532,height:364})
  const old=rail(),oldPrev=old.find(n=>n.help==='上一段'),oldBar=old.find(n=>n.key==='question-q12')
  assert.ok(oldPrev&&oldBar)
  server='remote';active='a14'
  Sessions.RoutedChanged.Fire()
  oldPrev.onPress()
  assert.equal(jump,null)
  oldBar.onHover({entered:true})
  assert.ok(Math.abs(rail().find(n=>n.key==='question-q12').w-23.8)<0.01)
})
test('标题与输入框之间没有空间时隐藏横杆',async()=>{
  const app=fixture()
  await app.ready
  app.services.Sessions.Routed=()=>({id:'a',serverId:'local'})
  app.services.Timeline.Turns=()=>turns
  assert.equal(app.render('window.overlay',{width:800,height:200}).length,0)
})
test('历史超过20页继续加载，游标重复时停止',async()=>{
  const app=fixture()
  await app.ready
  app.services.Sessions.Routed=()=>({id:'a',serverId:'local'})
  let n=0
  app.services.Server.RequestAsync=async()=>{
    if(++n>21)throw Error('重复游标')
    return {ok:true,json:{data:[{type:'user',id:'u'+n}],cursor:{next:String(Math.min(n,20))}}}
  }
  const rail=()=>app.render('window.overlay',{width:1532,height:640})
  app.setBounds('composerDock',{x:280,y:440,width:920,height:120})
  rail()
  await app.flush()
  assert.equal(rail().filter(x=>x.key?.startsWith('question-u')).length,21)
  assert.equal(n,21)
})
test('历史提问分页加载全部横杆，不限于当前已加载时间轴',async()=>{
  const app=fixture({beforeInit:s=>{
    s.Server.RequestAsync=async(method,path)=>{
      if(method!=='GET')return {ok:true}
      if(path.includes('/message')){
        if(path.includes('cursor=c1'))return {ok:true,json:{data:[
          {id:'u2',type:'user',text:'第二问',time:{created:2}}
        ],cursor:{}}}
        return {ok:true,json:{data:[
          {id:'u1',type:'user',text:'第一问',time:{created:1}}
        ],cursor:{next:'c1'}}}
      }
      return {ok:true,json:path==='/api/project'?[{id:'p',canonical:'D:/demo'}]:
        {data:[{id:'a',projectID:'p',time:{created:1,updated:2},title:'Demo'}]}}
    }
  }})
  await app.ready
  const {Sessions,Timeline}=app.services
  Sessions.Routed=()=>({id:'a',serverId:'local'})
  Timeline.Turns=()=>[
    {role:'user',messageId:'u2',text:'第二问',timestamp:2},
    {role:'assistant',messageId:'a2',text:'回答二',completed:true}
  ]
  Timeline.ActiveMessage=()=> 'a2'
  const rail=()=>app.render('window.overlay',{width:1532,height:600})
  assert.ok(rail().some(n=>n.key==='question-u2'))
  await app.flush()
  const bars=rail().filter(n=>n.key?.startsWith('question-u'))
  assert.deepEqual(bars.map(n=>n.key),['question-u1','question-u2'])
  assert.ok(bars[1].help.includes('回答二'))
  assert.ok(!bars[0].help.includes('回答二'))
})
test('会话切换后忽略旧回调，当前回答映射到提问，点击使用宿主高亮',async()=>{
  const app=fixture()
  await app.ready
  const {Sessions,Timeline}=app.services
  let current='a',jump
  Sessions.Routed=()=>({id:current,serverId:'local'})
  Timeline.Turns=()=>turns
  Timeline.ActiveMessage=()=>current==='a'?'a1':'a2'
  Timeline.ScrollToMessage=(...args)=>{jump=args;return true}
  const rail=()=>app.render('window.overlay',{width:1532,height:600})
  assert.equal(rail().find(n=>n.key==='question-rail').pin.left,281)
  assert.equal(rail().find(n=>n.key==='question-rail').pin.bottom,250)
  app.setBounds('sidebarContent',{x:11,y:48,width:180,height:700})
  assert.equal(rail().find(n=>n.key==='question-rail').pin.left,223)
  app.setBounds('composerDock',{x:280,y:320,width:920,height:120})
  assert.equal(rail().find(n=>n.key==='question-rail').pin.bottom,290)
  app.services.Layout.Narrow=()=>true
  assert.equal(rail().find(n=>n.key==='question-rail'),undefined)
  app.services.Layout.Narrow=()=>false
  const old=rail().find(n=>n.key==='question-q1')
  assert.ok(old.w>20)
  old.onPress()
  assert.deepEqual(jump,['a','q1',{highlight:true}])
  current='b'
  jump=null
  old.onPress()
  assert.equal(jump,null)
  assert.ok(rail().find(n=>n.key==='question-q2').w>old.w/2)
  assert.equal(app.slots['window.overlay'].render({},{width:400}),null)
  app.services.App.Route=()=>({kind:'settings'})
  assert.equal(app.slots['window.overlay'].render({},{width:800,height:600}),null)
})
