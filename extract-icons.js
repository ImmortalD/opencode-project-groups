// 仅开发时运行，从已确认的原型提取图案和色板；插件加载时不读 HTML。
const fs=require('node:fs')
const path=require('node:path')
const vm=require('node:vm')
const source=fs.readFileSync(path.join(__dirname,'docs/session-sidebar.html'),'utf8')
const part=(a,b)=>source.slice(source.indexOf(a),source.indexOf(b,source.indexOf(a)))
const data=vm.runInNewContext([
  part('const paths=','const icon='),
  part('const names=','const original='),
  part('const palette=','function editIcon'),
  '({patterns:[["首字母 / 纯色",""],...names.map((n,i)=>[n,paths[i+8]])],palette})'
].join(';\n'),{},{timeout:1000})
fs.writeFileSync(path.join(__dirname,'project-groups/art.js'),'module.exports='+JSON.stringify(data,null,2)+'\n')
