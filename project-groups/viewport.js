const ui=require('@opencode/ui')
const clamp=(x,lo,hi)=>Math.max(lo,Math.min(x,hi))

// 宿主管理滚轮和虚拟行；滑块拖动通过 scrollToIndex 定位到同一列表。
function viewport(store,redraw,scroll={}){
  let resizing,drag,offset=0,request,signature,measured
  return function draw(rows,toolbar,available,version,filter,focusRow,handlers){
    const {sidebarHeight:saved,hideNativeSessions}=store.get()
    const max=Math.max(80,available-72)
    const limit=h=>clamp(Math.round(h),Math.min(160,max),max)
    // The native list gets the remaining height below sidebar.section.
    // Keep the split height separate so toggling back restores it.
    const split=limit(Number.isFinite(saved)?saved:available*.75)
    const total=resizing?.height??(hideNativeSessions?available:split)
    const height=total-(toolbar?toolbar.h??32:0)-12
    const grip=ui.row({key:'sidebar-resize',h:12,w:'full',center:true,cursor:'row-resize',
      help:hideNativeSessions?'向上拖动显示原生列表':'上下拖动调整会话分组高度',hover:'surface-hover',radius:5,onDrag:e=>{
        if(e.phase==='down'){resizing={start:total,height:total};return}
        if(!resizing)return
        const next=hideNativeSessions&&e.dy>=-4?available:limit(resizing.start+e.dy)
        if(e.phase==='up'){
          resizing=null
          if(!e.cancelled&&next!==available)store.set({sidebarHeight:next,hideNativeSessions:false})
        }else resizing.height=next
        redraw()
      }},[ui.box({w:38,h:3,radius:2,fill:'border-strong'})])
    const ends=[]
    let size=0
    for(const row of rows){size+=row.height;ends.push(size)}
    const id=JSON.stringify([filter,rows.length,size,height])
    if(signature!==id){
      signature=id;measured=null;request=undefined
      offset=clamp(offset,0,Math.max(0,size-height))
    }
    const range=measured??Math.max(0,size-height)
    scroll.offset=offset
    scroll.height=height
    scroll.step=direction=>{
      if(direction<0?offset<=0:offset>=range)return false
      const edge=direction<0?offset-32:offset+height+32
      const index=ends.findIndex(end=>end>edge)
      request=index<0?rows.length-1:index
      redraw()
      return true
    }
    const length=Math.min(height,Math.max(24,Math.round(height*height/(height+range))))
    const travel=height-length
    const top=range?Math.round(travel*clamp(offset/range,0,1)):0
    const thumb=range>0?ui.row({key:'sidebar-thumb',w:9,h:length,center:true,cursor:'grab',radius:5,
      pin:{right:0,top},hover:'surface-hover',onDrag:e=>{
        if(e.phase==='down'){drag={top,offset};redraw();return}
        if(!drag)return
        const fraction=clamp((drag.top+e.dy)/travel,0,1)
        offset=e.cancelled?drag.offset:fraction*range
        const target=offset+(offset>drag.offset?height-1:0)
        const index=ends.findIndex(end=>end>target)
        request=index<0?rows.length-1:index
        if(e.phase==='up')drag=null
        redraw()
      }},[ui.box({w:5,h:length,radius:3,fill:'text-weaker'})]):null
    const list=ui.virtualList({key:'sidebar-scroll',w:'full',h:height,minH:0,clip:true,
      scrollY:true,gap:2,count:rows.length,estimatedRowHeight:Math.round(size/(rows.length||1))||36,
      version,rowKey:i=>rows[i].key,renderRow:i=>rows[i].render(),
      scrollToIndex:focusRow??request,
      onScroll:e=>{
        if(drag||signature!==id||!Number.isFinite(e.maxY)||!Number.isFinite(e.y))return
        if(measured===e.maxY&&offset===e.y)return
        measured=e.maxY;offset=e.y;request=undefined
        scroll.offset=offset
        scroll.moved?.()
        redraw()
      }})
    const container=handlers?ui.frame:ui.col
    return container({w:'full',h:total,shrink:false,...(handlers?{direction:'col',...handlers}:{})},[
      toolbar,ui.frame({key:'sidebar-content',h:height,w:'full',pr:range>0?10:0},[list,thumb]),grip
    ])
  }
}
module.exports={viewport}
