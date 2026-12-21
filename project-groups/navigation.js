const {railBounds,inferSidebarWidth,chooseSidebarModel}=require('./geometry')

function questions(turns){
  const rows=[]
  let last
  for(const t of turns){
    if(t.role==='user'){
      last={id:t.messageId,ids:[t.messageId],question:String(t.text||'').slice(0,220),timestamp:t.timestamp||0,answer:''}
      rows.push(last)
    }else if(last&&t.role==='assistant'){
      last.ids.push(t.messageId)
      last.answer=(last.answer+' '+String(t.text||'')).trim().slice(0,220)
    }
  }
  return rows
}

function registerNavigation(ctx,host,store,measure,changed,metrics){
  const ui=require('@opencode/ui')
  const timeline=host.svc('Timeline'),sessions=host.svc('Sessions'),server=host.svc('Server')
  const version=ctx.CreateSignal()
  const RAIL=72
  const layout=host.svc('Layout')
  const histories=new Map(),loading=new Set()
  let hover=null,refreshRoute=true,timelinePending=false
  // The sidebar belongs to this window; the chat split belongs to this session.
  // Never reuse a split persisted by another window or a previous launch.
  let sidebarEstimate=null,sidebarModel=null,measuredSession=null
  let sidebarModelWidth=null
  let probeDone=false,probeStage=null,probeOldRaw=0,probeWait=false,probeRetries=0,probeWidth=null,probeChat=400
  let measuredFloor=false,trackingFloor=false
  let reviewActive=false,reviewRaw=null,reviewWidth=null,reviewPending=false
  let lastSideRaw=null,sideSettled=true,settleSeq=0,settleTimer=null
  const redraw=()=>version.Fire()
  function noteSideRaw(raw){
    if(lastSideRaw==null){lastSideRaw=raw;return}
    if(raw===lastSideRaw)return
    lastSideRaw=raw;sideSettled=false
    const token=++settleSeq
    settleTimer?.cancel?.()
    settleTimer=task.delay(.35,()=>{
      if(token!==settleSeq)return
      settleTimer=null;sideSettled=true;redraw()
    })
  }
  function normalMeasure(hostWidth,raw){
    noteSideRaw(raw)
    if(!sidebarModel||sidebarModelWidth!==hostWidth){
      if(!sidebarModel){
        const chosen=chooseSidebarModel(hostWidth,raw,sidebarEstimate)
        if(chosen){
          sidebarModel={chatWidth:chosen.chatWidth,resized:chosen.resized}
          if(sideSettled)sidebarEstimate=chosen.width
        }
      }
      sidebarModelWidth=hostWidth
    }
    if(sidebarModel){
      const next=inferSidebarWidth(hostWidth,raw,sidebarEstimate,sideSettled,sidebarModel.chatWidth,sidebarModel.resized)
      if(next!=null)sidebarEstimate=next
    }
    return sidebarEstimate
  }
  function probeSidebar(hostWidth,raw){
    if(probeStage==='forcing'){
      const liveReview=reviewActive&&sidebarEstimate!=null
      if(!probeWait&&!(liveReview&&raw!==probeOldRaw&&raw!==320))return sidebarEstimate
      // A live drag reports 32 px buckets. Track them, but wait for the
      // exact release value before deriving the restored chat width.
      if(trackingFloor&&(!liveReview||raw%32===0)){
        noteSideRaw(raw)
        if(!sideSettled){
          if(!reviewActive)sidebarEstimate=inferSidebarWidth(hostWidth,raw,sidebarEstimate,false,400,true)??sidebarEstimate
          return sidebarEstimate
        }
      }
      const changed=raw!==probeOldRaw
      const forcedRaw=changed?raw:probeOldRaw
      const width=inferSidebarWidth(hostWidth,forcedRaw,null,true,400,true)
      if(width==null){
        probeDone=true;probeStage=null;measuredFloor=trackingFloor
        try{layout.ResizeSide?.(probeOldRaw)}catch{}
        return sidebarEstimate
      }
      probeWidth=width
      probeChat=changed?Math.round((400+forcedRaw-probeOldRaw)*100)/100:400
      if(!liveReview)sidebarEstimate=width
      probeStage='restoring';probeWait=false;probeRetries=0
      try{layout.ResizeSide?.(probeOldRaw)}catch{}
      task.delay(.06,()=>{probeWait=true;redraw()})
      return sidebarEstimate
    }
    if(probeStage==='restoring'){
      if(!probeWait)return sidebarEstimate
      if(Math.abs(raw-probeOldRaw)>.06&&probeRetries<4){
        probeRetries++;probeWait=false
        task.delay(.06,()=>{probeWait=true;redraw()})
        return sidebarEstimate
      }
      probeDone=true;probeStage=null
      sidebarModel={chatWidth:probeChat,resized:true}
      sidebarModelWidth=hostWidth
      sidebarEstimate=probeWidth??sidebarEstimate
      lastSideRaw=null;sideSettled=true
      measuredFloor=raw<=320.06
      if(reviewActive){
        reviewRaw=raw
        reviewWidth=hostWidth
        return sidebarEstimate
      }
      return measuredFloor?sidebarEstimate:normalMeasure(hostWidth,raw)
    }
    // At the 320 px minimum, many sidebar widths give the same SideWidth.
    // Leave subpixel headroom so the next right drag emits a width change.
    trackingFloor=raw===320
    if(trackingFloor)lastSideRaw=raw
    probeOldRaw=trackingFloor?320.25:raw
    probeStage='forcing';probeWait=false;probeRetries=0
    try{layout.ResizeSide?.(1e9)}catch{}
    task.delay(.06,()=>{probeWait=true;redraw()})
    return sidebarEstimate
  }
  function measureSidebar(hostWidth,raw,session,sideOpen){
    if(!(raw>0))return sidebarEstimate
    const closing=reviewActive&&!sideOpen&&!probeStage
    reviewActive=!!sideOpen
    if(closing||measuredSession!==session){
      reviewRaw=null;reviewPending=false
      measuredSession=session
      measuredFloor=false
      lastSideRaw=null
      sideSettled=true
      probeStage=null
      if(sidebarEstimate!=null&&raw!==320){
        const chatWidth=hostWidth-sidebarEstimate-24-raw
        sidebarModel={chatWidth:Math.max(400,chatWidth),resized:true}
        sidebarModelWidth=hostWidth
        if(reviewActive){reviewRaw=raw;reviewWidth=hostWidth}
        return sidebarEstimate
      }
    }
    if(probeStage)return probeSidebar(hostWidth,raw)
    // Both dividers can produce the same SideWidth. Keep the confirmed
    // anchor until a fresh measurement separates the two after release.
    if(reviewActive&&sidebarEstimate!=null&&typeof layout.ResizeSide==='function'){
      if(reviewRaw===null){
        reviewRaw=lastSideRaw??raw
        reviewWidth=sidebarModelWidth??hostWidth
      }
      if(raw!==reviewRaw||hostWidth!==reviewWidth){
        lastSideRaw=reviewRaw
        reviewRaw=raw;reviewWidth=hostWidth
        noteSideRaw(raw)
        reviewPending=true
      }
      if(reviewPending&&sideSettled){
        reviewPending=false
        return probeSidebar(hostWidth,raw)
      }
      return sidebarEstimate
    }
    if(raw!==320)measuredFloor=false
    if(raw===320&&typeof layout.ResizeSide==='function'&&!sideOpen){
      if(measuredFloor)return sidebarEstimate
      return probeSidebar(hostWidth,raw)
    }
    if(!probeDone&&!sidebarModel&&typeof layout.ResizeSide==='function')return probeSidebar(hostWidth,raw)
    return normalMeasure(hostWidth,raw)
  }
  timeline.Changed.Connect(()=>{
    if(timelinePending)return
    timelinePending=true
    task.delay(0.15,()=>{timelinePending=false;redraw()})
  })
  timeline.ActiveMessageChanged.Connect(redraw)
  sessions.RoutedChanged.Connect(()=>{hover=null;refreshRoute=true;redraw()})
  host.svc('Store').Value('preferences',{}).Changed.Connect(redraw)

  function loadHistory(s,force=false){
    const hkey=s.serverId+':'+s.id
    if(loading.has(hkey))return
    const old=histories.get(hkey)
    if(old&&!force)return
    loading.add(hkey)
    task.spawn(async()=>{
      try{
        if(server.IsLive&&!server.IsLive())throw Error('offline')
        const path='/api/session/'+server.EncodeUri(s.id)+'/message'
        const previous=new Map((old||[]).map(r=>[r.id,r.answer]))
        const rows=[],seen=new Set()
        const cursors=new Set()
        let url=path+'?limit=100&order=asc&type=user'
        while(url){
          const res=await server.RequestAsync('GET',url,undefined,{server:s.serverId})
          if(!res.ok)throw Error(res.error||'读取会话提问失败')
          const data=res.json?.data||[]
          for(const m of data){
            if(m?.type!=='user'||!m.id||seen.has(m.id))continue
            seen.add(m.id)
            rows.push({id:m.id,ids:[m.id],question:String(m.text||'').slice(0,220),
              timestamp:m.time?.created||0,answer:previous.get(m.id)||''})
          }
          const next=res.json?.cursor?.next
          if(!next||!data.length||cursors.has(next))break
          cursors.add(next)
          url=path+'?limit=100&type=user&cursor='+server.EncodeUri(next)
        }
        histories.set(hkey,rows)
      }catch{
        if(!histories.has(hkey))histories.set(hkey,[])
      }finally{
        loading.delete(hkey)
        redraw()
      }
    })
  }

  function render(view,props){
    changed.Version()
    const redrawVersion=version.Version()
    const windowHeight=Number(props?.height)
    if(Number.isFinite(windowHeight)&&windowHeight>0&&metrics.height!==windowHeight){
      metrics.height=windowHeight
      task.delay(0,()=>changed.Fire())
    }
    const route=host.svc('App')?.Route?.()
    if(route&&route.kind!=='session')return null
    if(layout.Narrow?.())return null
    const s=sessions.Routed(),cfg=store.get().nav
    if(!s||!cfg.show)return null
    const sideOpen=layout.RegionOpen?.(s.id)
    let rawSide=0
    try{rawSide=Number(layout.SideWidth?.())||0}catch{}
    const side=sideOpen?rawSide:0
    const hostWidth=props.width
    const width=hostWidth-side,height=measure?props.height:props.height??640
    const preferredWidth=Math.max(RAIL,Math.ceil(cfg.length*2.6)+18)
    const snapshot=measure?.snapshot?.()
    let bounds=snapshot?railBounds(snapshot,width,height,preferredWidth,cfg.distance):null
    if(!bounds&&!measure){
      const sidebar=measureSidebar(hostWidth,rawSide,s.serverId+':'+s.id,sideOpen)
      // Share the measured sidebar content width, independent of the rail gap.
      if(sidebar>0&&metrics.sidebarWidth!==sidebar){
        metrics.sidebarWidth=sidebar
        task.delay(0,()=>changed.Fire())
      }
      if((probeStage&&!trackingFloor&&!(sideOpen&&sidebar!=null))||hostWidth<1100)return null
      const gap=cfg.distance
      if(sidebar!=null){
        // SideWidth excludes the 8-point resize handle included in Bounds('sidebar').
        const left=Math.max(0,Math.round(sidebar+8+gap))
        const editing=host.svc('Composer')?.IsEmpty?.()===false
        const top=94,bottom=editing?Math.max(350,Math.ceil(height*.52)):150
        if(left<0||left+preferredWidth>width)return null
        bounds={left,top,bottom,width:preferredWidth}
      }else{
        const gutter=(width-248-952-16)/2
        const fallback=Math.max(0,248+gap)
        if(!Number.isFinite(gutter)||fallback+preferredWidth>248+gutter)return null
        const editing=host.svc('Composer')?.IsEmpty?.()===false
        bounds={left:fallback,top:94,bottom:editing?Math.max(350,Math.ceil(height*.52)):150}
      }
    }
    if(!bounds)return null
    const {left,top,bottom}=bounds
    const railWidth=bounds.width??preferredWidth
    const barWidth=Math.min(railWidth,Math.ceil(cfg.length*2.6)+8)
    const boxHeight=height-top-bottom
    if(boxHeight<3*(cfg.gap+4))return null
    const active=timeline.ActiveMessage()
    const key=[s.serverId,s.id,s.busy,redrawVersion,width,height,left,top,bottom,active,barWidth,railWidth,cfg.gap,cfg.preview,cfg.distance].join(':')
    return view.Memo('rail',key,()=>{
      const hkey=s.serverId+':'+s.id
      const base=histories.get(hkey)
      if(refreshRoute&&!loading.has(hkey)){
        refreshRoute=false
        loadHistory(s,!!base)
      }else if(base===undefined)loadHistory(s,false)
      const live=questions(timeline.Turns(s.id))
      let rows
      if(base&&base.length){
        rows=base.map(r=>({...r}))
        const index=new Map(rows.map(r=>[r.id,r]))
        for(const r of live){
          const cur=index.get(r.id)
          if(cur){
            if(r.ids.length)cur.ids=r.ids.slice()
            if(r.question)cur.question=r.question
            if(r.timestamp)cur.timestamp=r.timestamp
            if(r.answer)cur.answer=r.answer
          }else{
            rows.push({...r})
            index.set(r.id,rows[rows.length-1])
          }
        }
      }else rows=live
      if(!rows.length)return null
      const index=rows.findIndex(r=>r.ids.includes(active))
      const current=index<0?rows.length-1:index
      const center=hover==null?current:hover
      const preferred=cfg.gap+4
      let step=preferred,capacity=Math.max(1,Math.floor(boxHeight/preferred))
      if(rows.length*preferred<=boxHeight){
        capacity=rows.length
      }else{
        const fit=Math.floor(boxHeight/rows.length)
        if(fit>=9){step=fit;capacity=rows.length}
        else capacity=Math.max(1,Math.floor(boxHeight/preferred)-2)
      }
      const first=Math.max(0,Math.min(current-Math.floor(capacity/2),Math.max(0,rows.length-capacity)))
      function isCurrent(){
        const live=sessions.Routed()
        return !!live&&live.id===s.id&&live.serverId===s.serverId&&host.current()===s.serverId
      }
      function bar(r,i){
        const running=s.busy&&i===rows.length-1
        const distance=Math.abs(i-center)
        const length=Math.min(cfg.length,barWidth/2.6)*([2.6,1.85,1.4,1.15][distance]||1)
        const time=r.timestamp?host.svc('I18n').Date(r.timestamp,'dateTime'):''
        const label='第 '+(i+1)+' 问  '+time
        const preview=[label,r.question]
        if(cfg.preview==='qa'){
          if(running)preview.push('助手正在回复…')
          else if(r.answer)preview.push(r.answer)
        }
        function jump(){
          if(!isCurrent())return
          if(!timeline.ScrollToMessage(s.id,r.id,{highlight:true}))host.notify('暂时无法定位这条提问')
        }
        return ui.row({h:step,w:barWidth,align:'center',justify:'start'},[
          ui.col({key:'question-'+r.id,w:length,h:step,justify:'center',focusable:true,
            help:cfg.preview==='off'?undefined:preview.join('\n'),helpSide:'right',label,
            onHover:e=>{if(!isCurrent())return;hover=e.entered?i:null;redraw()},onPress:jump},[
            ui.box({w:length,h:3,radius:2,fill:running?'accent':i===current||i===hover?'text-strong':'text-weaker'})
          ])
        ])
      }
      // 超长对话按当前锚点分段，仍可经边界按钮跳到相邻段。
      const page=rows.slice(first,first+capacity).map((r,i)=>bar(r,first+i))
      function go(i){
        if(!isCurrent())return
        if(!timeline.ScrollToMessage(s.id,rows[i].id,{highlight:true}))host.notify('暂时无法定位这条提问')
      }
      function arrow(text,target,help){
        return ui.col({h:step,w:barWidth,justify:'center',focusable:true,role:'button',label:help,help,
          onPress:()=>go(target())},[ui.text(text,{size:10,color:'text-weak',weight:'semibold'})])
      }
      if(first>0)page.unshift(arrow('↑',()=>first-1,'上一段'))
      if(first+capacity<rows.length)page.push(arrow('↓',()=>first+capacity,'下一段'))
      return ui.row({key:'question-rail',pin:{left,top,bottom},w:railWidth,align:'center',justify:'start',clip:true},[
        ui.col({gap:0,align:'start'},page)
      ])
    })
  }
  ctx.AddSlot({id:'project-groups-question-nav',at:'window.overlay',render})
  ctx.AddSlot({id:'project-groups-layout-probe',at:'window.right',render:()=>null})
}
module.exports={questions,registerNavigation}
