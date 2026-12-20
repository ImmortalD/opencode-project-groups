// 检查设置页动画中间帧：同一 key 是否出现两次（新旧两层同时渲染 = 双重曝光）。
const fs=require('node:fs'),path=require('node:path'),os=require('node:os')
const {spawnSync}=require('node:child_process')
const exe=process.env.OPENCODE_DESKTOP||path.join(process.env.LOCALAPPDATA,'Programs/@opencode-aidesktop/opencode-desktop.exe')
const plugin=path.resolve(__dirname,'../project-groups')
const folder=fs.mkdtempSync(path.join(os.tmpdir(),'anim-diag3-'))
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
for(const at of [0.51,0.53,0.56,0.6,0.66,0.8]){
  const nodes=run([...initial,target],at)
  const seen=new Map(),dups=[]
  for(const n of nodes){
    if(!n.key)continue
    if(seen.has(n.key)){dups.push([n.key,seen.get(n.key),n.rect]);continue}
    seen.set(n.key,n.rect)
  }
  console.log('t='+at,'elements:',nodes.length,'dup-keys:',dups.length,dups.slice(0,5).map(d=>d[0]+' '+JSON.stringify(d[1])+'->'+JSON.stringify(d[2])).join(' | '))
}
