const ui=require('@opencode/ui')
const {groups,labels,decorate,hasProject}=require('./groups')
const {search,eligible,counts,rank,nextClockDelay}=require('./query')
const {summaryItems,inlineSummary,loadRow,pageHeight,rowInfo}=require('./display')
const {reorder,ordered,orderGroup}=require('./preferences')
const {badge}=require('./icons')
function pinIcon(pinned,size=15){
  const ink=pinned?'text-interactive':'text-weak'
  return ui.canvas({w:size,h:size,viewBox:[24,24],shapes:[
    {kind:'path',d:'M14 3 L21 10 L18 11 L14 15 L14 19 L5 10 L9 10 L13 6 Z',
      stroke:ink,strokeWidth:1.7,fill:pinned?ink:undefined},
    {kind:'path',d:'M9.5 14.5 L3 21',stroke:ink,strokeWidth:1.8}
  ]})
}
function searchIcon(){
  return ui.frame({key:'sidebar-search-icon',w:20,h:20,center:true},[
    ui.canvas({w:14,h:14,viewBox:[24,24],shapes:[
      {kind:'circle',center:[10.5,10.5],radius:6.5,stroke:'text-weak',strokeWidth:1.8},
      {kind:'line',from:[15.5,15.5],to:[20.5,20.5],color:'text-weak',width:1.8}
    ]})
  ])
}
const {button,weak,toggle}=require('./controls')
const {actions}=require('./actions')
const {viewport}=require('./viewport')
const {sidebarWidth,sidebarHeight}=require('./geometry')

function fallbackHeight(host,metrics){
  const observed=Number(metrics?.height)
  if(Number.isFinite(observed)&&observed>0){
    const estimate=Math.max(80,Math.round(observed)-178)
    if(estimate>=240)return estimate
  }
  try{
    const bounds=host.svc('Windows')?.ParentBounds?.()
    const height=Number(bounds?.height),scale=Number(bounds?.scale)
    if(Number.isFinite(height)&&height>0){
      const logical=height/(Number.isFinite(scale)&&scale>0?scale:1)
      const estimate=Math.max(80,Math.round(logical)-178)
      if(estimate>=240)return estimate
    }
  }catch{}
  return 540
}

function registerSidebar(ctx,host,changed,store,layout,metrics){
  const editor=ctx.CreateEditor(),system=host.svc('System')
  const clock=ctx.CreateSignal()
  let clockPending=false,clockTimer=null,clockDelay=0
  function scheduleClock(delay){
    if(delay==null){
      if(!clockPending)return
      clockTimer?.cancel?.()
      clockPending=false;clockTimer=null;clockDelay=0
      return
    }
    if(clockPending&&clockDelay<=delay)return
    clockTimer?.cancel?.()
    clockPending=true;clockDelay=delay
    clockTimer=task.delay(delay,()=>{clockPending=false;clockTimer=null;clockDelay=0;clock.Fire()})
  }
  const ops=actions(host,store)
  let batch=null
  let gesture=null
  const q={scope:0,cc:false,word:false,regex:false}
  const scopes=['全部会话','当前项目','未关联项目']
  const redraw=()=>changed.Fire()
  const scroll={moved:()=>gesture?.retarget?.()}
  const drawViewport=viewport(store,redraw,scroll)
  const relocate=require('./relocate').relocation(host,store)
  function autoScroll(token){
    if(gesture?.token!==token||!gesture.edge)return
    if(scroll.step(gesture.edge))task.delay(.16,()=>autoScroll(token))
  }
  let searchFolded=[],lastSearch='',reveal=false
  const offset=ms=>system.UtcOffset(ms)
  let expanded={},focus=0,matches=[],lastConfig={},scopeRows=[],displayed=[]
  const drafts=new Map(),tabs=host.svc('Tabs')
  function trackDraft(s){
    if(!drafts.size)return
    const list=tabs.List()
    for(const [id,pending] of drafts){
      const tab=list.find(t=>t.id===id&&t.server===pending.server)
      if(!tab){drafts.delete(id);continue}
      if(!s||s.serverId!==pending.server||tab.sessionId!==s.id)continue
      drafts.delete(id)
      const p=store.get(),orders={...p.orders},key=s.serverId+':'+s.id
      if(pending.existing.has(s.id))continue
      const project=hasProject(s.projectId)
      const lists=project?[s.serverId+':project:'+s.projectId,'recent']:['chats']
      const g=groups(decorate(host.snapshot(),p))
      for(const k of lists){
        const order=s.serverId+':'+k
        const cfg=p.config[k]||p.config.projects
        if(orders[order])orders[order]=[key,...orders[order].filter(x=>x!==key)]
        const rows=g[k]||g.projects.find(x=>x.key===k)?.children||[]
        const index=eligible(rows,cfg,system.Now(),false,false,orders[order]).findIndex(x=>x.key===key)
        if(!batch&&index>=(expanded[k]||cfg.maxRows))expanded[k]=Math.ceil((index+1)/cfg.maxRows)*cfg.maxRows
      }
      store.set({orders})
    }
  }
  tabs.Changed?.Connect(()=>{trackDraft(host.svc('Sessions').Routed());redraw()})
  host.svc('Sessions').RoutedChanged.Connect(s=>{
    if(!s)return
    trackDraft(s)
    const key=s.serverId+':'+s.id
    const p=store.get(),flag=p.flags[key],project=s.serverId+':project:'+s.projectId
    if(p.closedProjects.includes(project))store.set({closedProjects:p.closedProjects.filter(k=>k!==project)})
    if(flag?.closed||flag?.unread)ops.flag(key,{closed:false,...(flag.unread?{unread:false}:{})})
  })
  function scopeFor(b){
    if(!b||b.server!==host.current())return []
    const p=store.get(),g=groups(decorate(host.snapshot(),p))
    if(b.key==='projects')return g.projects.flatMap(x=>x.children)
    if(g[b.key])return g[b.key]
    return g.projects.find(x=>x.key===b.key)?.children||[]
  }
  function clear(){
    q.scope=0
    q.cc=q.word=q.regex=false
    focus=0
    editor.SetText('')
    editor.Focus()
    redraw()
  }
  editor.Changed.Connect(()=>{focus=0;redraw()})
  editor.KeyPressed.Connect(key=>{
    if(key==='Escape')clear()
    else if(matches.length){
      focus=(focus+(key==='ArrowUp'?-1:1)+matches.length)%matches.length
      reveal=true
      redraw()
    }
  })
  function render(){
    const snapshot=layout?.snapshot?.()
    const outerWidth=sidebarWidth(snapshot)
    const measuredWidth=Math.min(snapshot?.sidebarSections?.width??Infinity,
      outerWidth!=null?outerWidth-32:metrics.sidebarWidth!=null?metrics.sidebarWidth-24:Infinity)
    const measuredHeight=sidebarHeight(snapshot)
    const availableHeight=measuredHeight??fallbackHeight(host,metrics)
    const p=store.get(),now=system.Now(),nodes=[]
    const append=(key,height,render)=>nodes.push({key,height,render})
    if(batch&&batch.server!==host.current()){expanded=batch.before;batch=null}
    const snap=decorate(host.snapshot(),p)
    function begin(key,name){
      batch={key,name,server:snap.server,selected:[],folded:[],before:expanded,busy:false}
      expanded={...expanded}
      redraw()
    }
    function exitBatch(){
      if(!batch||batch.busy)return
      expanded=batch.before
      batch=null
      redraw()
    }
    const batchKeys={keys:['Escape'],onKey:e=>{if(e.keyName==='Escape')exitBatch()}}
    function selectedKeys(b){
      return scopeRows.filter(x=>b.selected.includes(x.key)).map(x=>x.key)
    }
    async function batchMenu(e){
      if(!batch||batch.busy)return
      const b=batch,keys=displayed.map(x=>x.key)
      const all=keys.length>0&&keys.every(k=>b.selected.includes(k))
      const targets=selectedKeys(b)
      const actions=[['read','标为已读'],['unread','标为未读'],['archive','归档'],['delete','删除']]
      const action=await host.svc('Menu').OpenAsync({x:e.x,y:e.y,items:[
        {id:'all',title:all?'取消全选':'全选',enabled:keys.length>0},{kind:'separator'},
        ...actions.map(([id,title])=>({id,title,enabled:targets.length>0,danger:id==='delete'}))
      ]})
      if(!action||batch!==b||b.busy||b.server!==host.current())return
      if(action==='all'){
        b.selected=all?b.selected.filter(k=>!keys.includes(k)):Array.from(new Set([...b.selected,...keys]))
        redraw()
        return
      }
      if(!targets.length||!actions.some(([id])=>id===action))return
      b.busy=true
      redraw()
      try{
        const result=await ops.run(scopeFor(b),targets,action,()=>{
          if(batch!==b)return []
          return scopeFor(b).filter(x=>b.selected.includes(x.key)).map(x=>x.key)
        })
        const live=new Set(scopeFor(b).map(x=>x.key))
        b.selected=b.selected.filter(k=>live.has(k)&&!result.succeeded.includes(k))
      }finally{b.busy=false;redraw()}
    }
    function toolbar(){
      const n=selectedKeys(batch).length
      return ui.frame({key:'batch-toolbar',direction:'col',w:'full',h:48,align:'start',gap:2,
        onContextMenu:batchMenu,help:'右键打开批量菜单，Esc 退出'},[
        ui.row({w:'full',h:18,align:'center',pl:9},[
          ui.text(batch.name+' · 已选 '+n+' 个会话',{size:12,color:'text-weak',shrink:true,truncate:true})
        ]),
        button('退出',exitBatch,{key:'batch-exit',disabled:batch.busy,help:'退出批量选择 (Esc)'})
      ])
    }
    const manualGroups=new Set(Object.keys(p.orders).map(orderGroup))
    for(const key of p.order){
      const signature=JSON.stringify([host.current(),p.config[key],manualGroups.has(key)])
      if(lastConfig[key]===signature)continue
      lastConfig[key]=signature
      for(const limits of batch?[expanded,batch.before]:[expanded]){
        for(const id of Object.keys(limits)){
          if(id===key||key==='projects'&&id.includes(':project:'))delete limits[id]
        }
      }
    }
    const searching=!batch&&(!!editor.Text()||!!q.scope)
    const filter=searching?JSON.stringify([editor.Text(),q]):''
    const reset=lastSearch!==filter
    if(reset){searchFolded=[];lastSearch=filter;focus=0}
    const result=searching?search(snap,{...q,text:editor.Text()}):null
    const g=result?groups({...snap,sessions:result.rows}):groups(snap)
    if(result||!p.config.projects.showEmptyProjects)g.projects=g.projects.filter(x=>x.children.length)
    const seen=new Set(),indices=[]
    matches=[]
    const projects=ordered(g.projects,p.orders[snap.server])
    // Header positions include all visible descendants, including collapsed/empty lists.
    let top=0
    const sections=[],projectRows=[],projectTargets=[]
    function insertion(group,id){
      if(batch||!gesture||(gesture.destination||gesture.group)!==group||gesture.to!==id||gesture.from===id)return null
      return ui.box({key:gesture.after?'insert-after':'insert-before',h:2,radius:1,fill:'text-interactive',
        pin:{left:2,right:2,[gesture.after?'bottom':'top']:0}})
    }
    const lifted=(group,id)=>gesture?.group===group&&gesture.from===id&&Math.abs(gesture.dy)>=4
    function preview(group,id,title,h){
      if(!lifted(group,id))return null
      return ui.row({key:'drag-preview',pin:{left:3,right:3,top:gesture.dy},h,raise:true,
        radius:7,px:10,gap:7,align:'center',fill:'surface-1',border:'text-interactive',borderWidth:1,
        enter:'fade scale spring:0.12'},[ui.text('⠿',{color:'text-interactive'}),
        ui.text(title,{weight:'semibold',truncate:true,shrink:true})])
    }
    function draggable(group,rows,id,move,session){
      if(batch||searching)return {}
      function onDrag(e){
        if(batch||host.current()!==snap.server){gesture=null;return}
        if(e.phase==='down'){gesture={group,from:id,to:id,start:scroll.offset,token:{}};return}
        if(gesture?.from!==id||gesture.group!==group)return
        const origin=rows.find(x=>x.id===id)
        if(!origin){gesture=null;redraw();return}
        const dy=e.dy+(session?scroll.offset-gesture.start:0)
        const y=origin.center+dy
        const nearest=rows.reduce((a,b)=>Math.abs(b.center-y)<Math.abs(a.center-y)?b:a,origin)
        const cross=session&&nearest.project&&nearest.project.id!==session.projectId
        const outside=session&&(Math.abs(nearest.center-y)>36||nearest.header&&!cross)
        // An expanded group may be taller than the whole viewport.
        const adjacent=rows[rows.indexOf(origin)+Math.sign(e.dy)]
        const to=outside?id:!session&&nearest===origin&&Math.abs(dy)>=26&&adjacent?adjacent.id:nearest.id
        const after=cross?nearest.header||y>nearest.center:dy>0
        if(e.phase==='up'){
          gesture=null
          if(to!==id&&!e.cancelled){
            const pos=after?'after':'before'
            if(cross)task.spawn(()=>relocate(session,nearest.project,to,pos))
            else if(!nearest.header)move(id,to,pos)
          }
          redraw()
        }else if(dy!==gesture.dy){
          const pos=y-scroll.offset
          const edge=session&&Math.abs(e.dy)>5?(pos<22?-1:pos>scroll.height-22?1:0):0
          const start=edge&&!gesture.edge
          const delta=e.dy
          gesture={...gesture,to,dy,after,edge,destination:cross?(nearest.header?'projects':snap.server+':'+nearest.project.key):group,
            retarget:session?()=>onDrag({phase:'move',dy:delta}):null}
          if(start){
            const token=gesture.token
            task.delay(.12,()=>autoScroll(token))
          }
          redraw()
        }
      }
      return {cursor:lifted(group,id)?'grabbing':session?'default':'grab',layout:true,raise:lifted(group,id),onDrag}
    }
    displayed=[]
    scopeRows=batch?(batch.key==='projects'?g.projects.flatMap(x=>x.children):
      g[batch.key]||projects.find(x=>x.key===batch.key)?.children||[]):[]
    if(snap.error){
      append('error',16,()=>weak(snap.error))
      append('retry',26,()=>button('重试',host.refresh))
    }else if(snap.loading)append('loading',16,()=>weak('正在读取会话…'))
    top=nodes.reduce((n,row)=>n+row.height,0)
    function header(key,name,rows,project){
      const closed=(searching?searchFolded:(batch||p).folded).includes(key)
      const positions=project?projectRows:sections
      const cfg=p.config[project?'projects':key]
      const totals=key==='projects'?counts(g.recent,rows.length):counts(rows)
      const items=summaryItems(cfg,totals,project?'projectSummary':'headerSummary')
      const height=36
      positions.push({id:key,center:top+height/2})
      if(project)projectTargets.push({id:key,center:top+height/2,project,header:true})
      top+=height+2
      append(project&&!batch?'menu-'+key:key,height+2,()=>renderHeader(key,name,project,closed,positions,items,height))
      return !closed
    }
    function renderHeader(key,name,project,closed,positions,items,height){
      const fold=()=>{
        if(searching){searchFolded=toggle(searchFolded,key);redraw();return}
        if(!batch)return store.set({folded:toggle(p.folded,key)})
        if(!batch.busy){batch.folded=toggle(batch.folded,key);redraw()}
      }
      const actions=[]
      if(!batch&&!searching){
        if(project||key==='chats')actions.push(button('＋',()=>{
          const remember=id=>{
          if(!id)return
          drafts.set(id,{server:snap.server,group:key,existing:new Set(snap.sessions.map(x=>x.id))})
          if(closed)store.set({folded:store.get().folded.filter(k=>k!==key)})
          redraw()
          }
          if(project)remember(host.create(project))
          else task.spawn(async()=>remember(await host.createChat()))
        },{help:'新建会话',revealOnHover:true,w:22}))
        actions.push(button('☑',()=>begin(key,name),{label:name+' · 批量选择',help:'批量选择',focusReturn:'batch-exit',revealOnHover:true,w:22}))
        if(!project)actions.push(button('⚙',()=>ops.quick(key,'options-'+key),{key:'options-'+key,help:'分组设置',w:24}))
      }
      const group=project?'projects':'sections'
      const move=(from,to,pos)=>{
        if(project)store.set({orders:{...p.orders,[snap.server]:reorder(projects.map(x=>x.key),from,to,pos)}})
        else store.set({order:reorder(p.order,from,to,pos)})
      }
      const title=ui.text(name,{truncate:true,shrink:!!project,minW:project?38:0,weight:'semibold'})
      const buttons=actions.length*27+2
      // Without a measurement let the native row clip to the actual space.
      const available=measuredWidth-buttons-(project?102:34+name.length*14)
      const headerRow=ui.row({
        key,w:'full',h:height,align:'center',gap:5,pl:project?8:0,pr:2,radius:6,
        hoverGroup:true,hover:'surface-hover',focusable:true,onPress:fold,help:project?.directory,
        fill:lifted(group,key)?'surface-selected':undefined,
        ...draggable(group,positions,key,move)
      },[
        ui.text(closed?'›':'⌄',{size:11,color:'text-weak',w:12,shrink:false}),
        project?badge(ui,p,project):null,title,
        available>0?inlineSummary(items,{shrink:!Number.isFinite(available),minW:0},available):null,ui.box({grow:1}),...actions,
        insertion(group,key),preview(group,key,name,height)
      ])
      if(!project||batch)return headerRow
      return ui.frame({key:'menu-'+key,w:'full',layout:true,raise:lifted(group,key),
        onContextMenu:e=>ops.projectMenu(e,project)},[headerRow])
    }
    function list(key,rows,project){
      const cfg=p.config[project?'projects':key]
      const orderKey=snap.server+':'+key
      const status=key==='running'||key==='unread'
      const sorted=eligible(rows,cfg,now,status,searching,p.orders[orderKey])
      const items=searching?sorted:sorted.slice(0,expanded[key]||cfg.maxRows)
      const paged=!searching&&sorted.length>cfg.maxRows
      const height=cfg.line&&(cfg.created||cfg.updated)?40:26
      const pending=key==='chats'&&!batch&&!searching?(tabs.List?.()||[]).filter(t=>
        t.server===snap.server&&!t.sessionId&&drafts.get(t.id)?.group==='chats').reverse():[]
      for(const tab of pending)append('draft-'+tab.id,height+2,()=>ui.frame({key:'chats-draft-'+tab.id,direction:'row',w:'full',
        h:height,pl:10,align:'center',radius:6,selected:tab.active,hover:'surface-hover',onPress:()=>tabs.Focus(tab.id)},
        [ui.text(tab.title||'新对话',{truncate:true,grow:1}),weak('草稿')]))
      top+=pending.length*(height+2)
      const step=height+2,indent=project?26:10
      const positions=project?projectTargets:[]
      items.forEach((x,i)=>positions.push({id:x.key,center:top+i*step+height/2,project}))
      top+=items.length?items.length*step:pending.length?0:16
      if(paged)top+=pageHeight
      if(batch)displayed.push(...items)
      function renderRow(i){
        const x=items[i],title=x.title||'新会话'
        const move=(from,to,pos)=>{
          const a=items.find(y=>y.key===from)
          const b=items.find(y=>y.key===to)
          if(!a||!b)return
          if(!!a.pin!==!!b.pin)return host.notify('置顶会话始终在前，请先调整置顶状态')
          const name=project?'projects':key
          const manual={...cfg}
          if(rank(a,cfg)!==rank(b,cfg))manual.priority=[]
          const keys=eligible(rows,cfg,now,status,true,p.orders[orderKey]).map(y=>y.key)
          store.set({orders:{...p.orders,[orderKey]:reorder(keys,from,to,pos)},config:{...p.config,[name]:manual}})
        }
        const {info,time,icons}=rowInfo(x,project?'projects':key,cfg,now,offset)
        const text={truncate:true,grow:1,shrink:true,weight:x.unread?'semibold':'regular'}
        const match=x.match
        const projectName=x.projectName||g.projects.find(y=>y.id===x.projectId)?.name||'未关联项目'
        const dates=[x.created,x.updated].map(ms=>ms?host.svc('I18n').Date(ms,'dateTime'):'—')
        const press=()=>{
          if(!batch)return ops.opened(x)
          if(!batch.busy){batch.selected=toggle(batch.selected,x.key);redraw()}
        }
        const manual=!searching&&!batch
        const wrapper={key:key+'-'+x.key,w:'full',cursor:lifted(orderKey,x.key)?'grabbing':'default',onPress:press,onContextMenu:batch?batchMenu:e=>ops.menu(e,x,sorted)}
        const content=manual?ui.row:ui.frame
        const filled=(searching?matches[focus]?.key===x.key:snap.active===x.id)?'surface-selected':undefined
        const node=content({w:'full',h:height,py:4,pl:indent,pr:4,
          ...(manual?draggable(orderKey,positions,x.key,move,x):{...wrapper,direction:'row'}),
          gap:4,align:'center',radius:6,focusable:true,hover:'surface-hover',hoverGroup:true,
          fill:lifted(orderKey,x.key)?'surface-2':filled,
          help:[projectName,title,x.directory,
            '创建时间  '+dates[0],'最近更新  '+dates[1]].join('\n'),
          onPress:press},[
          batch?ui.checkbox({text:'',presentation:true,checked:batch.selected.includes(x.key)}):null,
          ui.col({grow:1,shrink:true,gap:2},[
            ui.row({align:'center',gap:4},[
              ...icons,x.pin?pinIcon(true,13):null,
              match?ui.rich([title.slice(0,match[0]),{text:title.slice(match[0],match[1]),bold:true,color:'text-interactive'},title.slice(match[1])],text):ui.text(title,text),
              searching?ui.text(projectName,{size:11,color:'text-weak',truncate:true,maxW:74}):null,
              time
            ]),info?weak(info):null
          ]),
          batch?null:ui.row({revealOnHover:true},[
            ui.frame({w:20,h:22,center:true,role:'button',focusable:true,radius:5,hover:'surface-2',
              label:x.pin?'取消置顶':'置顶',help:x.pin?'取消置顶':'置顶',cursor:'pointer',
              onPress:()=>ops.flag(x.key,{pin:!x.pin})},[pinIcon(x.pin)]),
            button('×',()=>ops.flag(x.key,{hidden:true,idle:x.idle||0}),{help:'收到回复前隐藏',w:20})
          ]),insertion(orderKey,x.key),preview(orderKey,x.key,title,height)
        ])
        return manual?ui.frame({...wrapper,raise:lifted(orderKey,x.key),layout:true},[node]):node
      }
      items.forEach((x,i)=>{
        if(searching&&!seen.has(x.key)){
          seen.add(x.key);indices.push(nodes.length);matches.push(x)
        }
        nodes.push({key:key+'-'+x.key,height:step,render:()=>renderRow(i)})
      })
      if(!items.length&&!pending.length&&!searching)append(key+'-empty',16,()=>weak('　　暂无会话'))
      if(paged)append(key+'-more',pageHeight,()=>loadRow(items.length,sorted.length,cfg.maxRows,
        n=>{if(!batch?.busy){expanded[key]=n;redraw()}},indent,!!batch?.busy))
    }
    function compact(text,help,onPress,active=false){
      return ui.frame({key:'search-'+text,w:text==='Cc'?19:16,h:20,center:true,radius:4,role:'button',focusable:true,label:help,help,
        hover:'surface-hover',fill:active?'surface-selected':undefined,onPress},
        [ui.text(text,{size:10,weight:active?'bold':'regular',color:active?'text-interactive':'text-weak'})])
    }
    const bar=batch?null:ui.row({key:'sidebar-toolbar',w:'full',h:32,px:4,align:'center',gap:1,radius:8,border:'border-weak',borderWidth:1,fill:'surface-1'},[
      searchIcon(),
      ui.field({key:'sidebar-search',editor,label:'搜索会话标题',placeholder:'搜索会话标题',
        variant:'bare',grow:1,shrink:true,minW:0,keys:['ArrowUp','ArrowDown','Escape'],
        onSubmit:()=>{if(matches[focus])ops.opened(matches[focus])}}),
      searching?compact('×','清除搜索条件',clear):null,
      ...[['cc','Cc','区分大小写'],['word','W','全词匹配'],['regex','.*','正则表达式']].map(([k,t,help])=>
        compact(t,help,()=>{q[k]=!q[k];focus=0;editor.Focus();redraw()},q[k]))
    ])
    if(batch){
      const k=batch.key
      if(k==='projects'){
        if(header(k,labels[k],projects)){
          for(const project of projects)if(header(project.key,project.name,project.children,project))list(project.key,project.children,project)
        }
      }else if(g[k]){
        if(header(k,labels[k],g[k]))list(k,g[k])
      }else{
        const project=projects.find(x=>x.key===k)
        if(project&&header(k,project.name,project.children,project))list(k,project.children,project)
      }
    }else{
      if(result)append('search-summary',18,()=>weak(result.error||scopes[q.scope]+' · '+result.rows.length))
      for(const key of p.order){
      if(p.hidden.includes(key)||!header(key,labels[key],g[key]))continue
      if(key==='projects'){
        for(const project of projects)if(header(project.key,project.name,project.children,project))list(project.key,project.children,project)
      }else list(key,g[key])
      }
    }
    if(focus>=matches.length)focus=0
    const target=reset?0:reveal?indices[focus]:undefined
    reveal=false
    scheduleClock(nextClockDelay(snap.sessions,Object.values(p.config),now))
    return drawViewport(nodes,batch?toolbar():bar,availableHeight,changed.Version()+':'+editor.Version()+':'+clock.Version(),filter,target,
      batch?{...batchKeys,onContextMenu:batchMenu}:null)
  }
  ctx.AddSlot({id:'project-groups-sidebar',at:'sidebar.section',render:view=>view.Memo('groups',changed.Version()+':'+editor.Version()+':'+clock.Version(),render)})
}
module.exports={registerSidebar}
