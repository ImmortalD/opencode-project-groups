const plugin=require('@opencode/plugin')
const {connect}=require('./host')
const {registerSidebar}=require('./sidebar')
const {preferences}=require('./preferences')
const {registerSettings}=require('./settings')
const {registerNavigation}=require('./navigation')
const {observeLayout}=require('./geometry')

module.exports=plugin.defineWindow(ctx=>{
  const changed=ctx.CreateSignal()
  const invalidate=()=>changed.Fire()
  const host=connect(ctx,invalidate)
  let queued=false
  function queue(){
    if(queued)return
    queued=true
    task.delay(0.5,()=>{queued=false;return host.refresh()})
  }
  const sessions=host.svc('Sessions')
  sessions.Changed.Connect(s=>{if(host.observe(s))queue()})
  sessions.RoutedChanged.Connect(()=>{invalidate();queue()})
  host.svc('Servers').Changed.Connect(queue)
  for(const prefix of ['session.created','session.updated','session.moved','session.deleted','session.idle','project.']){
    host.svc('Server').OnEvent(prefix).Connect(queue)
  }
  const store=preferences(ctx,changed)
  const layout=observeLayout(host,invalidate)
  const windowMetrics={height:0}
  registerSidebar(ctx,host,changed,store,layout,windowMetrics)
  registerSettings(ctx,host,changed,store)
  registerNavigation(ctx,host,store,layout,changed,windowMetrics)
  task.spawn(host.refresh)
})
