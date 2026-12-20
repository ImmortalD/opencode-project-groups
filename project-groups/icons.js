const {patterns,palette}=require('./art')
function valid(hex){
  return typeof hex==='string'&&hex.length===7&&hex[0]==='#'&&
    hex.slice(1).toLowerCase().split('').every(c=>'0123456789abcdef'.includes(c))
}
function style(p,project){
  const value=p.icons[project.key]||{}
  return {shape:0,color:palette[project.name.length%palette.length],rule:0,...value}
}
function badge(ui,p,project,value=style(p,project)){
  const {shape,color,rule}=value
  const show=rule===1||!rule&&p.initials
  const hex=valid(color)?color:'#347fea'
  const l=[1,3,5].reduce((sum,i,j)=>{
    const x=parseInt(hex.slice(i,i+2),16)/255
    return sum+[.2126,.7152,.0722][j]*(x<=.04045?x/12.92:Math.pow((x+.055)/1.055,2.4))
  },0)
  const ink=ui.hex(l>.18?'#111111':'#ffffff')
  const d=patterns[shape]?.[1]
  return ui.box({w:20,h:20,radius:5,center:true,fill:ui.hex(hex)},[
    d?ui.canvas({w:16,h:16,viewBox:[24,24],shapes:[{kind:'path',d,stroke:ink,strokeWidth:1.8}]}):
    ui.text(show?Array.from(project.name)[0].toUpperCase():'',{color:ink,size:11,weight:'bold'})
  ])
}
module.exports={patterns,palette,valid,style,badge}
