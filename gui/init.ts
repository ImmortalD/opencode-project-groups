import { bindLanguage } from './i18n/index'
import plugin from '@opencode/plugin'
import { connect } from './services/host'
import { registerSidebar } from './sidebar/sidebar'
import { preferences } from './core/preferences'
import { registerSettings } from './settings/settings'
import { registerNavigation } from './navigation/navigation'
import { observeLayout } from './navigation/geometry'

export default plugin.defineWindow((ctx) => {
    const changed = ctx.CreateSignal<[]>()
    const invalidate = () => changed.Fire()
    bindLanguage(ctx, invalidate)
    const host = connect(ctx, invalidate)
    let queued = false
    function queue(event?: { serverId?: string }) {
        if (event?.serverId && event.serverId !== host.current()) return
        if (queued) return
        queued = true
        // 合并半秒内到达的路由和会话事件，避免连续拉取全部分页。
        task.delay(0.5, () => {
            queued = false
            return host.refresh()
        })
    }
    const sessions = host.svc('Sessions')
    sessions.Changed.Connect((s) => {
        if (host.observe(s)) queue()
    })
    sessions.RoutedChanged.Connect(() => {
        invalidate()
        queue()
    })
    host.svc('Servers').Changed.Connect(() => queue())
    for (const prefix of [
        'session.created',
        'session.updated',
        'session.moved',
        'session.deleted',
        'session.idle',
        'project.',
    ]) {
        host.svc('Server').OnEvent(prefix).Connect(queue)
    }
    const store = preferences(ctx, changed)
    const layout = observeLayout(host, invalidate)
    const windowMetrics = { height: 0 }
    registerSidebar(ctx, host, changed, store, layout, windowMetrics)
    registerSettings(ctx, host, changed, store)
    registerNavigation(ctx, host, store, layout, changed, windowMetrics)
    task.spawn(host.refresh)
})
