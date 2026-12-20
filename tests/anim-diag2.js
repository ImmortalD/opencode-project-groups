// 检查设置页展开动画中间帧：文本矩形是否互相叠压（截图症状）。
const fs=require('node:fs'),path=require('node:path'),os=require('node:os')
const {spawnSync}=require('node:child_process')
const exe=process.env.OPENCODE_DESKTOP||path.join(process.env.LOCALAPPDATA,'Programs/@opencode-aidesktop/opencode-desktop.exe')
const plugin=path.resolve(__dirname,'../project-groups')
const folder=fs.mkdtempSync(path.join(os.tmpdir(),'anim-diag2-'))
function run(events,at){
  const script=path.join(folder,'events.json'),tree=path.join(folder,'tree.json')
  fs.writeFileSync(script,JSON.stringify(events))
  const r=spawnSync(exe,['--scene','settings','--plugin-dir',plugin,'--script',script,'--size','1440x900','--tree',tree,'--at',String(at)],{encoding:'utf8',timeout:30000})
  if(r.status!==0)throw Error(r.stdout+r.stderr)
  return JSON.parse(fs.readFileSync(tree,'utf8')).elements
}
const initial=require('./settings-click.json')
const base=run(initial,1.5)
const head=base.find(n=>n.key==='section-4')
const target={t:0.5,type:'click',x:head.rect[0]+head.rect[2]/2,y:head.rect[1]+head.rect[3]/2}
for(const at of [0.54,0.58,0.62,0.66,0.72]){
  const nodes=run([...initial,target],at).filter(n=>typeof n.text==='string'&&n.text.trim()&&n.rect[3]>0&&n.rect[2]>0)
  let hits=0,shown=0
  for(let i=0;i<nodes.length&&shown<6;i++)for(let j=i+1;j<nodes.length;j++){
    const a=nodes[i].rect,b=nodes[j].rect
    const x=Math.min(a[0]+a[2],b[0]+b[2])-Math.max(a[0],b[0])
    const y=Math.min(a[1]+a[3],b[1]+b[3])-Math.max(a[1],b[1])
    if(x>2&&y>2){hits++;if(shown++<6)console.log('t='+at,'OVERLAP',JSON.stringify(nodes[i].text.slice(0,10)),JSON.stringify(a),'<->',JSON.stringify(nodes[j].text.slice(0,10)),JSON.stringify(b))}
  }
  console.log('t='+at,'text-overlaps:',hits)
}
