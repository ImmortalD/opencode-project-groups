const ui=require('@opencode/ui')
const {valid}=require('./icons')
const {button,weak}=require('./controls')
const clamp=x=>Math.max(0,Math.min(1,x))
const encode=rgb=>'#'+rgb.map(x=>Math.round(x).toString(16).padStart(2,'0')).join('')
const decode=hex=>[1,3,5].map(i=>parseInt(hex.slice(i,i+2),16))
function rgb(h,s,v){
  return [5,3,1].map(n=>{
    const k=(n+6*h)%6
    return 255*v*(1-s*clamp(Math.min(k,4-k)))
  })
}
function picker(ctx,host,changed){
  const hex=ctx.CreateEditor(),channels=['r','g','b'].map(()=>ctx.CreateEditor())
  const values=()=>channels.map(e=>e.Text())
  const validChannel=x=>/^\d{1,3}$/.test(x)&&+x<=255
  const ready=()=>valid(hex.Text())&&values().every(validChannel)
  let h=0,s=0,v=0,syncing=false,save
  function sync(color,source){
    if(syncing)return
    syncing=true
    try{
      if(valid(color)){
        const [r,g,b]=decode(color),max=Math.max(r,g,b),d=max-Math.min(r,g,b)
        if(source!=='drag'){
          if(d)h=(((max===r?(g-b)/d:max===g?2+(b-r)/d:4+(r-g)/d)+6)%6)/6
          s=max?d/max:0
          v=max/255
        }
        if(source!=='rgb')channels.forEach((e,i)=>e.SetText(String([r,g,b][i])))
        if(source!=='hex')hex.SetText(color)
      }
    }finally{syncing=false}
    changed.Fire()
  }
  hex.Changed.Connect(()=>sync(hex.Text(),'hex'))
  for(const e of channels)e.Changed.Connect(()=>{
    if(!syncing)sync(values().every(validChannel)?encode(values().map(Number)):null,'rgb')
  })
  function gradient(height,colors,vertical=false){
    return {kind:'rect',rect:[0,0,288,height],gradient:{from:[0,0],to:vertical?[0,height]:[288,0],
      stops:colors.map((color,i)=>({offset:i/(colors.length-1),color:ui.hex(color)}))}}
  }
  function strip(hue){
    const height=hue?16:144
    const shapes=hue?[gradient(height,['#ff0000','#ffff00','#00ff00','#00ffff','#0000ff','#ff00ff','#ff0000'])]:
      [gradient(height,['#ffffff',encode(rgb(h,1,1))]),gradient(height,['#00000000','#000000ff'],true)]
    return ui.row({key:hue?'picker-hue':'picker-sv',w:288,h:height,onDrag:e=>{
      if(e.cancelled)return
      if(hue)h=clamp(e.fx)
      else{s=clamp(e.fx);v=1-clamp(e.fy)}
      sync(encode(rgb(h,s,v)),'drag')
    }},[
      ui.canvas({w:288,h:height,viewBox:[288,height],shapes}),
      ui.box({w:14,h:14,radius:7,border:ui.hex('#ffffff'),borderWidth:2,
        fill:ui.hex(encode(rgb(h,hue?1:s,hue?1:v))),pin:{left:Math.round(274*(hue?h:s)),top:hue?1:Math.round(130*(1-v))}})
    ])
  }
  function panel(){
    const field=(key,editor,w,invalid)=>ui.col({gap:3},[weak(key.toUpperCase()),
      ui.field({key:'picker-'+key,editor,size:'small',w,invalid})])
    return ui.col({w:288,gap:12},[
      strip(false),strip(true),
      ui.row({gap:6,align:'end'},[
        field('hex',hex,94,!valid(hex.Text())),
        ...channels.map((e,i)=>field('rgb'[i],e,44,!validChannel(e.Text()))),
        ui.box({key:'picker-preview',w:34,h:30,radius:7,fill:ui.hex(encode(rgb(h,s,v))),border:'border-weak',borderWidth:1})
      ]),ready()?null:weak('输入 #RRGGBB 或 0–255 的 RGB 分量')
    ])
  }
  const close=()=>{save=null;host.svc('Dialog').Close()}
  ctx.AddDialog({id:'group-color',title:'选择颜色',size:'small',onDismiss:()=>{save=null},
    render:view=>view.Memo('picker',changed.Version(),()=>ui.col({pad:20,gap:16,align:'center'},[
      panel(),ui.row({gap:8},[button('取消',close),button('确定',()=>{
        if(!ready()||!save)return
        const apply=save,value=hex.Text()
        close();apply(value)
      },{key:'picker-save',disabled:!ready(),variant:'primary'})])
    ]))})
  return {hex,panel,ready,sync,open:(color,apply)=>{
    save=apply;sync(color);host.svc('Dialog').Open('group-color')
  }}
}
module.exports={picker}
