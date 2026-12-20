// 点击设置页 section 展开后，在多个时间点抓树，检查是否出现两层内容同时渲染（同一文本出现两次）。
const fs=require('node:fs'),path=require('node:path'),os=require('node:os')
const {spawnSync}=require('node:child_process')
const exe=process.env.OPENCODE_DESKTOP||path.join(process.env.LOCALAPPDATA,'Programs/@opencode-aidesktop/opencode-desktop.exe')
const plugin=path.resolve(__dirname,'../project-groups')
const folder=fs.mkdtempSync(path.join(os.tmpdir(),'anim-diag-'))
function run(events,at){
  const script=path.join(folder,'events.json'),tree=path.join(folder,'tree.json')
  fs.writeFileSync(script,JSON.stringify(events))
  const r=spawnSync(exe,['--scene','settings','--plugin-dir',plugin,'--script',script,'--size','1440x900','--tree',tree,'--at',String(at)],{encoding:'utf8',timeout:30000})
  if(r.status!==0)throw Error(r.stdout+r.stderr)
  return JSON.parse(fs.readFileSync(tree,'utf8')).elements
}
const initial=require('./settings-click.json') // 打开插件设置页
const click={t:0.5,type:'click',x:310,y:633}   // settings 页里 section-4 的位置与 smoke 相同？
const base=run(initial,1.5)
const head=base.find(n=>n.key==='section-4')
console.log('section-4 header rect:',JSON.stringify(head&&head.rect))
const target={t:0.5,type:'click',x:head.rect[0]+head.rect[2]/2,y:head.rect[1]+head.rect[3]/2}
for(const at of [0.56,0.62,0.7,0.85,1.3]){
  const nodes=run([...initial,target],at)
  const texts={}
  for(const n of nodes){
    if(typeof n.text!=='string'||!n.text.trim()||n.rect[3]<=0)continue
    const key=n.text.slice(0,12)
    ;(texts[key]=texts[key]||[]).push(n.rect)
  }
  const dup=Object.entries(texts).filter(([,rs])=>rs.length>1&&rs.some(r=>Math.abs(r[1]-rs[0][1])>4))
  console.log('t='+at,'elements:',nodes.length,'duplicated-texts:',JSON.stringify(dup.slice(0,8)))
}
