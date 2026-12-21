const ui=require('@opencode/ui')
const {weak}=require('./controls')
const {labels}=require('./groups')
const {elapsed,line}=require('./query')
const names={...labels,pending:'待处理',error:'错误',sessions:'会话'}
function indicator(k,ink){
  const color=ui.hex(ink)
  if(k==='running')return ui.icon('refresh',{size:11,spin:true,color})
  if(k==='unread')return ui.box({w:7,h:7,radius:4,fill:color})
  const d=k==='pending'?'M6 9 C6 1 18 1 18 9 C18 14 21 16 21 16 L3 16 C3 16 6 14 6 9 Z M10 20 Q12 22 14 20':
    'M9 9 L15 15 M15 9 L9 15'
  const shapes=[{kind:'path',d,stroke:color,strokeWidth:2}]
  if(k==='error')shapes.push({kind:'circle',center:[12,12],radius:10,stroke:color,strokeWidth:2})
  return ui.canvas({w:12,h:12,viewBox:[24,24],shapes})
}
function summaryItems(c,n,field){
  return c[field].filter(k=>c[field+'Shown'][k]&&n[k]>0).flatMap(k=>{
    const parts=c[field+'Parts'][k]||['number','text']
    if(!parts.length)return []
    return [{k,parts,number:String(n[k]??0),color:c[field+'DotColors'][k]}]
  })
}
function inlineSummary(items,props={},available=Infinity){
  if(!items.length)return null
  // 预留图标、等宽数字和间距。窄栏先去掉有图标的状态文案。
  const width=({k,parts,number})=>(parts.includes('dot')?14:0)+
    (parts.includes('number')?7*number.length:0)+(parts.includes('text')?names[k].length*10+4:0)
  const fits=xs=>xs.reduce((sum,x)=>sum+width(x),0)+7*(xs.length-1)<=available
  const compact=!fits(items)
  const help=compact?items.map(x=>x.number+' '+names[x.k]).join(' · '):undefined
  if(compact)items=items.map(x=>x.parts.includes('dot')?{...x,parts:x.parts.filter(p=>p!=='text')}:x)
  const dense=!fits(items)
  let remaining=available
  const nodes=[]
  for(const [i,item] of items.entries()){
    const {k,parts,number,color}=item
    remaining-=width(item)+(i?3:0)
    if(dense&&remaining<(i===items.length-1?0:13)){
      nodes.push(ui.text('…',{size:10,color:'text-weak'}))
      break
    }
    const bits=[]
    let text=''
    function flush(){
      const ink=!color?'text-weak':['unread','projects','sessions'].includes(k)?ui.hex(color):'text-interactive'
      if(text)bits.push(ui.text(text,{size:10,weight:'medium',color:ink,tabular:true}))
      text=''
    }
    for(const part of parts){
      if(part==='dot'){flush();bits.push(indicator(k,color))}
      else text+=(text?' ':'')+(part==='number'?number:names[k])
    }
    flush()
    nodes.push(ui.row({align:'center',gap:2},bits))
  }
  return ui.row({key:'inline-summary',align:'center',gap:dense?3:7,help,clip:true,...props},nodes)
}
const pageHeight=24
function loadRow(shown,total,size,change,pl=0,disabled=false){
  const action=(label,n,help)=>ui.row({role:'button',label,help,disabled,focusable:!disabled,
    h:pageHeight,align:'center',shrink:false,radius:4,hover:disabled?undefined:'surface-hover',
    onPress:()=>{if(!disabled)change(n)}},[ui.text(label,{size:11,color:'text-weak'})])
  return ui.row({w:'full',h:pageHeight,align:'center',gap:8,pl,pr:4},[
    ui.text(shown===total?'已全部显示（'+total+' 条）':'已显示 '+shown+' / '+total+' 条',
      {size:11,shrink:true,truncate:true,color:'text-weak'}),
    ...(shown===total?[action('回到首屏',size,'只显示第一页')]:[
      action('更多',shown+size,'再加载下一页 '+size+' 条'),action('全部',Infinity,'一次加载全部剩余 '+(total-shown)+' 条')])
  ])
}
function rowInfo(x,key,c,now,offset){
  const time=x.busy?(key!=='unread'&&c.duration?elapsed(now-x.started):''):
    key!=='running'&&x.unread&&c.unreadDuration&&elapsed(x.duration)?'用时 '+elapsed(x.duration):''
  const field=key==='projects'?'projectSummary':'headerSummary'
  const icons=c[field].filter(k=>c.sessionStatuses.includes(k)&&(k==='running'?x.busy:x[k]))
    .map(k=>ui.row({key:'session-status-'+k,help:names[k],label:names[k],align:'center',shrink:false},
      [indicator(k,c[field+'DotColors'][k])]))
  return {info:line(x,now,c,offset),time:time?weak(time):null,icons}
}
module.exports={names,summaryItems,inlineSummary,loadRow,pageHeight,rowInfo}
