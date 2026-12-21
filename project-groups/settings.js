const ui=require('@opencode/ui')
const {groups,labels,decorate,directoryPath,directoryFilter}=require('./groups')
const {button,weak,check,select,toggle,movable}=require('./controls')
const {sorts,formats,eligible}=require('./query')
const {names,summaryItems,inlineSummary,loadRow,rowInfo}=require('./display')
const {defaults,orderGroup}=require('./preferences')
const {badge,style,patterns,palette}=require('./icons')
const keys=Object.keys(labels)
const previewLimit=10
const headings=['侧栏分组',...Object.values(labels)]
const descriptions=[
  '只列出正在运行的会话，完成后自动移出。',
  '列出未读、待处理或出错的会话。同一会话只显示一次。',
  '每个项目单独排序和分页，项目行可单独配置汇总。',
  '汇集各项目内的会话，不包含未关联项目的对话。',
  '只显示未关联项目的会话。'
]


function registerSettings(ctx,host,changed,store){
  const input=ctx.CreateEditor(),colors=require('./color').picker(ctx,host,changed),hex=colors.hex
  const redraw=()=>changed.Fire()
  input.Changed.Connect(redraw)
  let tab='display',open=[],draft=null,filter=0
  const {dispatch,set}=store
  const directory=ctx.CreateEditor()
  function addDirectory(){
    const path=directoryPath(directory.Text()),roots=store.get().hiddenDirectories
    if(!path)return host.notify('请输入完整目录路径，请勿使用 . 或 .. 路径段。')
    if(directoryFilter(roots)(path))return host.notify('该目录已在隐藏范围内。')
    directory.SetText('')
    set({hiddenDirectories:[...roots,path]})
  }
  function pickDirectory(){
    task.spawn(async()=>{
      try{
        const path=await host.svc('Workspace').PickDirectoryAsync()
        if(path)directory.SetText(path)
      }catch{host.notify('无法打开目录选择器，请手动输入路径。')}
    })
  }
  const numbers=new Map(),pages=new Map()
  function spinner(id,label,unit,value,min,max,save){
    let state=numbers.get(id)
    if(!state){
      const editor=ctx.CreateEditor()
      state={editor,value,save,draft:String(value)}
      numbers.set(id,state)
      editor.SetText(String(value))
      state.apply=(submit=false)=>{
        if(numbers.get(id)!==state)return
        const text=editor.Text(),next=Number(text)
        if(text===''||(min<0&&text==='-')){
          state.draft=text
          if(!submit)return
          host.notify(`请输入 ${min}～${max} 的整数`)
          editor.SetText(String(state.value))
          return
        }
        if(!(min<0?/^-?\d+$/:/^\d+$/).test(text)||next<min||next>max){
          editor.SetText(state.draft)
          return
        }
        state.draft=text
        if(next===state.value)return
        state.value=next
        state.save(next)
      }
      state.step=delta=>{
        editor.SetText(String(Math.min(max,Math.max(min,state.value+delta))))
        state.apply()
      }
      editor.Changed.Connect(()=>state.apply())
      editor.KeyPressed.Connect(key=>{
        if(key==='ArrowUp'||key==='ArrowDown')state.step(key==='ArrowUp'?1:-1)
      })
    }
    state.save=save
    if(state.value!==value){
      state.value=value
      state.draft=String(value)
      state.editor.SetText(String(value))
    }
    const arrow=delta=>ui.frame({key:id+(delta>0?'-up':'-down'),w:18,h:12,center:true,
      role:'button',label:(delta>0?'增加':'减少')+' 1 '+unit,hover:'surface-hover',
      radius:3,onPress:()=>state.step(delta)},[ui.text(delta>0?'▲':'▼',{size:9,color:'text-weak'})])
    return [ui.row({key:id+'-control',w:76,h:28,align:'center',gap:0},[
      ui.field({key:id,editor:state.editor,w:76,label,keys:['ArrowUp','ArrowDown'],onSubmit:()=>state.apply(true)}),
      ui.col({pin:{right:2,top:2}},[arrow(1),arrow(-1)])
    ]),weak(unit)]
  }
  const started=host.svc('System').Now()-65000

  function render(modal=false){
    const p=store.get(),snap=decorate(host.snapshot(),p),g=groups(snap)
    const now=host.svc('System').Now(),offset=t=>host.svc('System').UtcOffset(t)
    const nodes=[ui.text('调整侧栏排序与显示、项目图标，以及会话内的问题导航。',{size:13,color:'text-weak',wrap:true,mb:8}),
      ui.tabs({value:tab,variant:'underline',items:[
      {id:'display',label:'排序与显示'},{id:'icons',label:'项目图标'},{id:'nav',label:'会话导航'}
    ],onChange:e=>{tab=e.value;redraw()}})]

    const caption=(title,desc)=>ui.col({gap:4,grow:1,shrink:true,minW:145},[
      ui.text(title,{size:13,weight:'medium',color:'text-strong',wrap:true}),
      desc?ui.text(desc,{size:12,color:'text-weak',lineHeight:18,wrap:true}):null
    ].filter(Boolean))

    function setting(title,desc,controls){
      const content=Array.isArray(controls)
        ? ui.row({gap:8,wrap:true,align:'center',justify:'end',shrink:true,minW:0,minH:28},controls)
        : controls
      return ui.row({w:'full',gap:16,align:'center',py:15},[caption(title,desc),content])
    }

    function block(title,desc,controls){
      return ui.col({w:'full',gap:10,py:15},[
        ui.col({gap:2,w:'full'},[
          ui.text(title,{size:13,weight:'medium',color:'text-strong'}),
          desc?ui.text(desc,{size:12,color:'text-weak',lineHeight:18,wrap:true}):null
        ].filter(Boolean)),
        controls
      ])
    }

    function card(items,key){
      const out=[]
      for(const item of items.filter(Boolean)){
        if(out.length)out.push(ui.box({w:'full',h:1,fill:'border-weak'}))
        out.push(item)
      }
      return ui.col({key,layout:false,enter:'none',exit:'none',w:'full',gap:0,fill:'surface-1',radius:10,border:'border-weak',borderWidth:1,px:19,py:2},out)
    }

    function segments(label,pairs,current,fn){
      return ui.segmented({label,showLabels:true,value:String(current),
        items:pairs.map(([value,name])=>({id:String(value),label:name})),
        onChange:e=>fn(e.value)})
    }

    function colorButton(key,c,patch,only){
      return ui.row({key:'color-'+only+'-'+key,w:28,h:26,center:true,radius:6,
        focusable:true,role:'button',label:'选择颜色',help:'选择颜色',hover:'surface-hover',
        onPress:()=>colors.open(c[key],value=>patch({[key]:value}))},
        [ui.box({w:17,h:17,radius:9,fill:ui.hex(c[key]),border:'border-weak',borderWidth:1})])
    }

    function section(i,build){
      const key=keys[i-1],c=p.config[key]
      const base=key&&defaults(key)
      const custom=key&&(Object.keys(base).some(k=>JSON.stringify(base[k])!==JSON.stringify(c[k]))||
        Object.keys(p.orders).some(id=>orderGroup(id)===key))
      const expanded=open.includes(i)
      const toggleSection=()=>{open=toggle(open,i);redraw()}
      const header=ui.frame({
        layout:false,enter:'none',exit:'none',
        key:'section-'+i,direction:'row',w:'full',align:'center',gap:6,py:9,pr:4,mt:5,radius:6,
        focusable:true,role:'button',label:(expanded?'收起':'展开')+headings[i],
        hover:'surface-hover',onPress:toggleSection,keys:['Enter',' '],
        onKey:e=>{if(e.keyName==='Enter'||e.keyName===' ')toggleSection()}
      },[
        ui.text(headings[i],{size:15,weight:'bold',color:'text-strong'}),
        key?inlineSummary(summaryItems(c,sample(key),'headerSummary'),{shrink:true}):null,
        ui.box({grow:1}),
        p.hidden.includes(key)?weak('已隐藏'):null,custom?weak('已自定义'):null,
        ui.text(expanded?'⌄':'›',{size:16,color:'text-weak',w:16,textAlign:'center'})
      ])
      const children=[header]
      if(expanded){
        if(key)children.push(weak(descriptions[i-1]))
        if(i===1||i===2)children.push(ui.text('状态分组始终保留所有符合状态的会话，仅按条数分页。',{size:12,color:'text-interactive',wrap:true}))
        children.push(card(build(),'panel-'+i))
        if(key)children.push(ui.row({w:'full',align:'center',gap:6,justify:'end'},[
          p.undo?.key===key?weak('已恢复「'+labels[key]+'」默认设置'):null,
          p.undo?.key===key?button('撤销',()=>dispatch({undo:true})):null,
          button('恢复默认',()=>{
            pages.delete(key)
            for(const id of numbers.keys())if(id.startsWith(key+'-'))numbers.delete(id)
            dispatch({only:key,reset:true})
          },{variant:'outline',disabled:!custom})
        ]))
      }
      nodes.push(ui.col({key:'group-'+i+'-'+open.join('-'),w:'full',gap:8,layout:false,enter:'none',exit:'none'},children))
    }

    function sample(key){
      const [running,pending,error,projects,sessions,unread]={
        running:[3,2,0,2,3,0],unread:[0,2,2,3,6,6],projects:[2,2,2,4,13,5],
        recent:[2,2,2,3,13,5],chats:[1,2,0,0,6,0]
      }[key]
      return {running,pending,error,projects,sessions,unread}
    }
    function groupSettings(only){
      const c=p.config[only],status=only==='running'||only==='unread',project=only==='projects'
      const patch=values=>{pages.delete(only);dispatch({only,patch:values})}
      const flag=(k,name)=>check(name,c[k],v=>patch({[k]:v}))
      const parts=[]
      function chips(field,order,active,titles,save){
        return order.map(k=>movable(only+'-'+field,order,k,
          ui.row({gap:3,align:'center',px:5,py:2,radius:6,fill:'surface-2'},[
            ui.text('⠿',{size:11,color:'text-weaker'}),
            check(titles[k],active.includes(k),v=>save(order,order.filter(x=>x===k?v:active.includes(x))))
          ]),xs=>save(xs,xs.filter(x=>active.includes(x)))))
      }
      function preview(title,n,item){
        const field=item?'projectSummary':'headerSummary'
        return ui.row({gap:6,align:'center',py:4},[
          item?badge(ui,p,item):null,ui.text(title,{size:12,weight:'medium'}),
          inlineSummary(summaryItems(c,n,field),{shrink:true,minW:0})
        ])
      }
      function summary(field,title){
        const order=c[field],shown=c[field+'Shown'],enabled=c[field+'Parts'],ink=c[field+'DotColors']
        parts.push(setting(title+' · 显示顺序','拖动排序，取消勾选可隐藏。',
          chips(field,order,order.filter(k=>shown[k]),names,(xs,on)=>patch({
            [field]:xs,[field+'Shown']:Object.fromEntries(xs.map(k=>[k,on.includes(k)]))
          }))))
        for(const k of order){
          const xs=enabled[k],plain=k==='projects'||k==='sessions'
          const all=Array.from(new Set([...xs,...(plain?[]:['dot']),'number','text']))
          parts.push(setting(title+' · '+names[k],k==='pending'?'等待授权、回答问题或人工交互。':k==='error'?'本次运行失败。':null,[
            ...chips(field+'-'+k,all,xs,{dot:k==='unread'?'圆点':'图标',number:'数量',text:'Aa'},
              (_,on)=>patch({[field+'Parts']:{...enabled,[k]:on}})),
            colorButton(k,ink,v=>patch({[field+'DotColors']:{...ink,...v}}),only+'-'+field)
          ]))
        }
      }
      function range(k,title){
        parts.push(setting(title,'只显示最近几天内'+title.slice(0,2)+'的会话，0 天表示不限。',
          spinner(only+'-'+k,title,'天',c[k],0,9999,value=>patch({[k]:value}))))
      }
      const examples=[preview(labels[only],sample(only))]
      parts.push(block(labels[only]+'分组标题预览',null,ui.col({gap:4},examples)))
      summary('headerSummary','分组标题')
      parts.push(setting('会话排序','直接拖动会话可调整位置。选择时间排序可清除拖动顺序。',
        select('会话排序',sorts.map((name,i)=>[i+1,name]),c.sort,v=>patch({sort:+v}),{w:160})))
      if(!status){
        parts.push(setting('优先排序','置顶始终在前。',chips('priority',Array.from(new Set([...c.priority,'running','unread'])),
          c.priority,{running:'运行中优先',unread:'未读优先'},(_,priority)=>patch({priority}))))
        range('updatedDays','更新时间')
        range('createdDays','创建时间')
      }
      parts.push(setting('最多显示','每页显示的会话数。',
        spinner(only+'-maxRows','最多显示','条',c.maxRows,1,9999,maxRows=>patch({maxRows}))))
      if(!status)parts.push(setting('例外开关','只影响时间筛选，仍占用分页名额。',flag('keep','始终显示置顶、运行中和未读的会话')))
      if(project)switchRow('showEmptyProjects','显示没有会话的项目')
      const lists=project?g.projects.filter(x=>c.showEmptyProjects||x.children.length):[{key:only,name:labels[only],children:g[only]}]
      const signature=JSON.stringify([snap.server,c])
      if(pages.get(only)?.signature!==signature)pages.set(only,{signature,limits:new Map()})
      const limits=pages.get(only).limits,rows=[]
      let remaining=previewLimit
      for(const list of lists){
        if(!remaining){rows.push(weak('...'));break}
        const all=eligible(list.children,c,now,status,false,p.orders[snap.server+':'+list.key])
        const requested=limits.get(list.key)||c.maxRows
        const shown=all.slice(0,Math.min(requested,remaining))
        remaining-=shown.length
        rows.push(weak(list.name+' · '+shown.length+' / '+all.length))
        if(!shown.length)rows.push(weak('暂无会话'))
        for(const x of shown)rows.push(ui.row({gap:6,align:'center',h:26},[
          ui.text(x.title||'新会话',{size:12,grow:1,shrink:true,truncate:true}),
          weak([x.pin&&'置顶',x.busy&&'运行中',x.unread&&'未读',x.pending&&'待处理',x.error&&'错误',!project&&x.projectName].filter(Boolean).join(' · '))
        ]))
        const changePage=n=>{limits.set(list.key,n);redraw()}
        const clipped=!remaining&&shown.length<all.length
        if(clipped){
          if(requested>c.maxRows)rows.push(ui.row({role:'button',label:'回到首屏',focusable:true,
            hover:'surface-hover',onPress:()=>changePage(c.maxRows)},[weak('回到首屏')]))
        }else if(all.length>c.maxRows)rows.push(loadRow(shown.length,all.length,c.maxRows,changePage))
        if(all.length<list.children.length)rows.push(weak('另有 '+(list.children.length-all.length)+' 条被时间筛选隐藏，仍可搜索'))
        if(clipped){rows.push(weak('...'));break}
      }
      parts.push(block('分页预览 · 最多显示 '+c.maxRows+' 条',null,ui.col({w:'full',gap:4},rows.length?rows:[weak('暂无项目')])))
      function switchRow(k,title){
        parts.push(setting(title,null,ui.switch({label:title,checked:c[k],onChange:e=>patch({[k]:e.checked})})))
      }
      if(only!=='unread')switchRow('duration','运行中显示耗时')
      if(only!=='running')switchRow('unreadDuration','显示上次回复耗时')
      const field=project?'projectSummary':'headerSummary'
      const statuses=c[field].filter(k=>k!=='projects'&&k!=='sessions')
      parts.push(setting('会话状态图标','顺序和颜色跟随'+(project?'项目行':'分组标题')+'，勾选要在会话名前显示的状态。',
        statuses.map(k=>check(names[k],c.sessionStatuses.includes(k),
          on=>patch({sessionStatuses:statuses.filter(v=>v===k?on:c.sessionStatuses.includes(v))})))))
      switchRow('line','显示时间行')
      if(c.line){
        const order=c.reverse?['updated','created']:['created','updated']
        parts.push(setting('时间项与顺序','拖动排序，Aa 控制文字。',order.map(k=>movable(only+'-dates',order,k,
          ui.row({gap:4,align:'center',px:6,py:2,radius:6,fill:'surface-2'},[
            weak('⠿'),flag(k,k==='created'?'创建时间':'更新时间'),flag(k+'Label','Aa')
          ]),xs=>patch({reverse:xs[0]==='updated'})))))
        parts.push(setting('时间显示格式',null,segments('时间显示格式',formats.map((name,i)=>[i,name]),c.format,v=>patch({format:+v}))))
        if(!c.format)parts.push(setting('相对时间范围','超过此天数显示具体日期。',
          spinner(only+'-relativeDays','相对时间范围','天',c.relativeDays,1,9999,relativeDays=>patch({relativeDays}))))
      }
      const samples=[{busy:true,pending:true},{unread:true,error:true},{}]
      parts.push(block('会话行预览',null,ui.col({gap:6},samples.map((sample,i)=>{
        const row=rowInfo({...sample,busy:sample.busy||only==='running',unread:sample.unread||only==='unread',
          started,duration:31000+i*9000,created:now-518400000,updated:now-3000},only,c,now,offset)
        return ui.col({gap:2},[ui.row({align:'center',gap:5},[...row.icons,ui.text(['检查项目配置','整理会话记录','更新说明文档'][i],{size:12,grow:1}),row.time]),row.info?weak(row.info):null])
      }))))
      if(project){
        const previews=['opencode-plugins','示例项目',...(c.showEmptyProjects?['空项目']:[])].map((name,i)=>{
          const item={name,key:'sample-'+i}
          return preview(item.name,[{running:1,pending:2,sessions:6,unread:3},{sessions:5,error:2,unread:2},{}][i],item)
        })
        parts.push(block('项目行预览',null,ui.col({gap:4},previews)))
        summary('projectSummary','项目行')
        parts.push(setting('项目图标',null,button('编辑项目图标',()=>{tab='icons';redraw()})))
      }
      return parts
    }
    function display(){
      nodes.push(card([setting('隐藏原始的会话',p.hideNativeSessions?'当前 Desktop 无法单独隐藏原生「项目」区，开关仅保存偏好。':'保留 OpenCode 原生项目和会话列表。',[
        weak(p.hideNativeSessions?'开启':'关闭'),
        ui.switch({key:'hide-native',label:'隐藏原始的会话',checked:p.hideNativeSessions,onChange:e=>set({hideNativeSessions:e.checked})})
      ])],'native'))
      nodes.push(card([block('不显示的项目','运行中、未读、项目、最近、对话都会隐藏所选目录及其子目录中的项目和会话。保留会话历史。',
        ui.col({w:'full',gap:8},[
          ui.row({w:'full',gap:8,align:'center',wrap:true},[
            ui.field({key:'hidden-path',editor:directory,label:'目录路径',placeholder:'输入完整目录路径',grow:1,shrink:true,minW:150,size:'small',onSubmit:addDirectory}),
            button('选择目录',pickDirectory,{variant:'outline'}),
            button('添加',addDirectory,{variant:'primary'})
          ]),
          ...p.hiddenDirectories.map(path=>ui.row({w:'full',align:'center',gap:8},[
            ui.text(path,{size:12,grow:1,shrink:true,minW:0,truncate:true,help:path}),
            button('移除',()=>set({hiddenDirectories:store.get().hiddenDirectories.filter(x=>x!==path)}))
          ]))
        ]))],'hidden-directories'))
      section(0,()=>[
        ...[['running','有会话正在运行时列在侧栏，和项目、最近使用相同的会话样式。'],
          ['unread','列出未读、待处理或出错的会话。同一会话只显示一次。'],
          ['recent','只显示项目内的近期会话，不包含「对话」中的无项目会话。'],
          ['chats','集中显示未关联项目的会话，不再混入「最近」。']].map(([k,desc])=>{
          const title='显示「'+labels[k]+'」分组'
          return setting(title,desc,ui.switch({key:'show-'+k,label:title,checked:!p.hidden.includes(k),
            onChange:e=>set({hidden:e.checked?p.hidden.filter(x=>x!==k):Array.from(new Set([...p.hidden,k]))})}))
        }),
        setting('分组顺序','拖动调整侧栏中分组的先后，隐藏的分组保留位置。',
          ui.row({gap:7,wrap:true,align:'center',justify:'end',shrink:true,minW:0},p.order.map(k=>movable('settings-order',p.order,k,
            ui.row({gap:5,align:'center',px:8,py:7,radius:7,fill:'surface-2',border:'border-weak',borderWidth:1},[
              ui.text('⠿',{size:11,color:'text-weaker'}),
              ui.text(labels[k],{size:12})
            ]),order=>set({order}))))),
        ui.text('「项目」始终显示。拖动上方选项或侧栏分组标题即可调整顺序，也可聚焦后按 Alt + ←/→。',{size:12,color:'text-weak',lineHeight:18,wrap:true,py:14})
      ])

      nodes.push(ui.text('分组设置',{size:15,weight:'bold',color:'text-strong',mt:8}))
      keys.forEach((key,i)=>section(i+1,()=>groupSettings(key)))
    }

    function icons(){
      nodes.push(ui.col({w:'full',gap:10,fill:'surface-1',border:'border-weak',borderWidth:1,radius:10,px:14,py:10},[
        ui.row({w:'full',align:'center',gap:12,wrap:true},[
          ui.text('显示',{size:12,weight:'medium',color:'text-base',grow:1}),
          check('显示项目首字母',p.initials,initials=>set({initials}))
        ]),
        ui.box({w:'full',h:1,fill:'border-weak'}),
        ui.row({w:'full',gap:8,align:'center',wrap:true},[
          ui.field({editor:input,placeholder:'名称、路径、色值或图案',grow:1,shrink:true,minW:160,size:'small'}),
          select('图标类型',[[0,'全部项目'],[1,'首字母'],[2,'纯色'],[3,'自定义图案']],filter,v=>{filter=+v;redraw()},{w:136}),
          button('重置筛选',()=>{input.SetText('');filter=0;redraw()},{variant:'outline'})
        ])
      ]))
      const filtered=[]
      for(const x of g.projects){
        const v=style(p,x),kind=v.shape?3:v.rule===1||!v.rule&&p.initials?1:2
        const type=kind===3?'自定义图案 · '+patterns[v.shape]?.[0]:kind===1?'首字母':'纯色'
        if(filter&&filter!==kind||![x.name,x.directory,v.color,type].join(' ').toLowerCase().includes(input.Text().toLowerCase()))continue
        filtered.push(ui.row({w:'full',gap:10,align:'center',py:10},[
          badge(ui,p,x),
          ui.col({gap:2,grow:1,shrink:true,minW:0},[
            ui.text(x.name,{size:13,weight:'medium',truncate:true}),
            weak(x.directory||'未指定目录'),weak(type+' · '+v.color)
          ]),
          select('首字母',[[0,'跟随全局'],[1,'始终显示'],[2,'始终隐藏']],v.rule,
            rule=>dispatch({icon:x.key,value:{...v,rule:+rule}}),{w:112}),
          button('编辑图标',()=>{
            draft={project:x,value:{...v}}
            colors.sync(v.color)
            host.svc('Dialog').Open('project-icon')
          },{variant:'outline'}),
          button('恢复默认',()=>dispatch({icon:x.key,value:{rule:v.rule}}),{variant:'ghost'})
        ]))
      }
      if(filtered.length)nodes.push(card(filtered))
      else nodes.push(weak('没有匹配的项目，请调整关键词或重置筛选。'))
    }

    function iconEditor(){
        if(!draft)return null
        const {project}=draft,key=project.key,nodes=[]
        const close=()=>{draft=null;host.svc('Dialog').Close()}
        const value={...draft.value,color:hex.Text()}
        const reset=()=>{
          draft.value={shape:0,rule:value.rule}
          colors.sync(style({...p,icons:{}},project).color)
          redraw()
        }
        const validColor=colors.ready()
        nodes.push(ui.row({w:'full',align:'center',gap:10,wrap:true},[
          badge(ui,p,project,value),
          ui.col({gap:2,grow:1,shrink:true,minW:110},[
            ui.text('编辑图标',{size:14,weight:'semibold',color:'text-strong'}),
            ui.text(project.name,{size:12,color:'text-weak',truncate:true})
          ]),
          button('恢复默认',reset,{variant:'ghost'}),
          button('取消',close,{variant:'outline'}),
          button('保存',()=>{if(validColor){close();dispatch({icon:key,value})}},
            {disabled:!validColor,variant:'primary'})
        ]))
        nodes.push(ui.col({w:'full',gap:8,fill:'surface-1',border:'border-weak',borderWidth:1,radius:10,px:14,py:12},[
          ui.text('图案',{size:12,weight:'medium',color:'text-base'}),
          ui.box({cols:4,gap:6,w:'full'},patterns.map(([name],shape)=>
            ui.button({text:name,size:'small',variant:shape===value.shape?'neutral':'outline',w:'full',
              onPress:()=>{draft.value.shape=shape;redraw()}})))
        ]))
        nodes.push(ui.col({w:'full',gap:10,fill:'surface-1',border:'border-weak',borderWidth:1,radius:10,px:14,py:12},[
          colors.panel(),
          ui.box({cols:20,gap:5,w:'full'},palette.map((color,i)=>
            ui.box({key:'swatch-'+i,w:'full',aspect:1,radius:5,fill:ui.hex(color),focusable:true,help:color,
              onPress:()=>colors.sync(color),border:color===value.color?'text-strong':undefined,
              borderWidth:color===value.color?2:0}))),
          weak('拖动色板或选择预设，预览会实时更新。')
        ]))
        return ui.col({h:'full',w:'full',scrollY:true,gap:12,pad:16},nodes)
    }

    function nav(){
      const n=p.nav,save=patch=>set({nav:{...n,...patch}})
      nodes.push(card([
        setting('会话导航','在正文左侧显示提问导航，点击即可跳转。',
          check('显示会话导航',n.show,show=>save({show}))),
        ...(n.show?[
          setting('距左侧会话框','范围 -500～999 px，负数向左移动。',
            spinner('nav-distance','距左侧会话框距离（px）','px',n.distance,-500,999,distance=>save({distance}))),
          setting('横杆长度','当前或悬停的横杆会放大显示。',
            segments('横杆长度',[[12,'短'],[17,'标准'],[22,'长']],n.length,v=>save({length:+v}))),
          setting('横杆间距','调整横杆之间的垂直间距。',
            segments('横杆间距',[[7,'紧凑'],[10,'标准'],[14,'宽松']],n.gap,v=>save({gap:+v}))),
          setting('悬停预览','鼠标移到横杆上时显示的内容。',
            segments('悬停预览',[['qa','问答'],['q','仅提问'],['off','关闭']],n.preview,v=>save({preview:v})))
        ]:[])
      ]))
      if(!n.show)return
      const previewGap=Math.max(0,Math.round(n.distance*.5))
      nodes.push(ui.col({w:'full',gap:10,fill:'surface-1',border:'border-weak',borderWidth:1,radius:10,px:14,py:12},[
        ui.row({w:'full',align:'center',gap:8},[
          ui.text('效果预览',{size:12,weight:'medium',color:'text-base',grow:1}),
          ui.text(n.distance+' px',{key:'nav-preview-distance',size:11,color:'text-weak',shrink:false})
        ]),
        ui.row({key:'nav-preview',w:'full',h:96,align:'center',fill:'surface-2',radius:8,px:16,py:10},[
          ui.col({w:84,h:68,gap:5,fill:'surface-1',border:'border-weak',borderWidth:1,radius:6,px:10,py:9,shrink:false},[
            ui.box({w:42,h:4,radius:2,fill:'text-weaker'}),
            ui.box({w:30,h:4,radius:2,fill:'text-weaker'}),
            ui.box({w:36,h:4,radius:2,fill:'text-weaker'}),
            ui.text('会话框',{size:10,color:'text-weak'})
          ]),
          ui.box({key:'nav-preview-gap',w:previewGap,h:1,shrink:false}),
          ui.col({gap:n.gap,align:'start',shrink:false,...(n.distance<0?{pin:{left:Math.max(16,100+Math.round(n.distance*.5)),top:20}}:{})},[1.4,1.85,2.6,1.85,1.4].map(m=>
            ui.box({w:n.length*m,h:3,radius:2,fill:m===2.6?'text-strong':'text-weaker'})))
        ]),
        ui.text('点击横杆跳转到提问，较早的历史由 Desktop 加载。窄窗口自动隐藏。',
          {size:11,color:'text-weak',wrap:true})
      ]))
    }

    if(modal)return iconEditor()
    if(tab==='display')display()
    else if(tab==='icons')icons()
    else nav()
    return ui.col({w:'full',gap:12,pt:2,pb:32},nodes)
  }
  ctx.AddDialog({id:'project-icon',title:'项目图标',size:'large',onDismiss:()=>{draft=null},
    render:view=>view.Memo('icon-editor',changed.Version(),()=>render(true))})
  // 编辑器聚焦和光标移动不会改变设置版本，整页缓存会丢失这些更新。
  ctx.AddSettingsPage({id:'groups',title:'会话分组',render:()=>{changed.Version();return render()}})
}

module.exports={registerSettings}
