// 通过本机 CLI 对接只读 API；仅输出聚合数量。此脚本不加载 GUI，也不提供写操作。
const {execFileSync}=require('node:child_process')
const assert=require('node:assert/strict')
const {connect}=require('../project-groups/host')
const {groups}=require('../project-groups/groups')
const path=require('node:path')
const cli=process.env.OPENCODE_CLI||process.env.PATH.split(path.delimiter)
  .map(dir=>path.join(dir,'node_modules/@opencode/cli/bin/opencode.exe')).find(p=>require('node:fs').existsSync(p))||'opencode'
const services={
  Servers:{Current:()=>'local'},Sessions:{List:()=>[],Routed:()=>null},
  Server:{
    EncodeUri:encodeURIComponent,
    RequestAsync:async(method,path)=>{
      assert.equal(method,'GET')
      assert.ok(path==='/api/project'||path.startsWith('/api/session?archived=false&limit=100'))
      const raw=execFileSync(cli,['api','get',path],{encoding:'utf8',maxBuffer:32*1024*1024})
      return {ok:true,json:JSON.parse(raw)}
    }
  }
}
const host=connect({GetService:k=>services[k]},()=>{})
host.refresh().then(()=>{
  const snap=host.snapshot()
  assert.ok(!snap.error,snap.error)
  const g=groups(snap)
  assert.equal(g.recent.length+g.chats.length,snap.sessions.filter(s=>!s.parentId&&!s.archived).length)
  assert.equal(g.projects.reduce((n,p)=>n+p.children.length,0),g.recent.length)
  console.log('GET OK',Object.fromEntries(Object.entries(g).map(([k,v])=>[k,v.length])))
})
