const ui=require('@opencode/ui')
const {reorder}=require('./preferences')
const button=(text,onPress,props={})=>ui.button({text,onPress,variant:'ghost',size:'small',...props})
const weak=text=>ui.text(String(text),{size:11,color:'text-weak',truncate:true})
const row=(...children)=>ui.row({gap:6,wrap:true,align:'center'},children)
const check=(text,checked,fn)=>ui.checkbox({text,checked:!!checked,onChange:e=>fn(e.checked)})
const select=(label,items,value,fn,props={})=>ui.select({label,value:String(value),
  options:items.map(([id,label])=>({value:String(id),label})),onChange:e=>fn(e.value),...props})
const toggle=(xs,k)=>xs.includes(k)?xs.filter(x=>x!==k):[...xs,k]
function movable(group,keys,key,node,save){
  function move(delta){
    const i=keys.indexOf(key)
    if(i<0||!delta)return
    const j=Math.max(0,Math.min(keys.length-1,i+delta))
    if(i!==j)save(reorder(keys,key,keys[j],j<i?'before':'after'))
  }
  return ui.frame({key:'move-'+group+'-'+key,direction:'row',focusable:true,keys:['alt+left','alt+right'],radius:6,
    onKey:e=>move(e.keyName==='alt+left'?-1:1)},[
    ui.row({key:'grip-'+group+'-'+key,cursor:'grab',onDrag:e=>{
      if(e.phase!=='up'||e.cancelled||Math.abs(e.dx)<12)return
      const stride=group==='settings-order'?62:(e.width||65)+8
      move(Math.sign(e.dx)*Math.max(1,Math.round(Math.abs(e.dx)/stride)))
    }},[node])
  ])
}
module.exports={button,weak,row,check,select,toggle,movable}
