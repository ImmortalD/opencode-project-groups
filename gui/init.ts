import { bindLanguage } from './i18n/index'
import plugin from '@opencode/plugin'
import { connect } from './services/host'
import { registerSidebar } from './sidebar/sidebar'
import { preferences } from './core/preferences'
import { registerSettings } from './settings/settings'
import { registerNavigation } from './navigation/navigation'
import { observeLayout } from './navigation/geometry'

// Each window owns its host connections, measurements and render
// signals. Only values explicitly written through Store are shared.
export default plugin.defineWindow((ctx) => {
    const changed = ctx.CreateSignal<[]>()
    const invalidate = () => changed.Fire()
    bindLanguage(ctx, invalidate)
    const host = connect(ctx, invalidate)
    let queued = false

    // Session events can arrive for servers outside this window. Filter
    // them before scheduling a refresh of the active server.
    function queue(event?: { serverId?: string }) {
        if (event?.serverId && event.serverId !== host.current()) return
        if (queued) return
        queued = true
        // Coalesce route and session events over half a second. One refresh
        // can fetch several pages, so avoid starting a full fetch for
        // every notification.
        task.delay(0.5, () => {
            queued = false
            return host.refresh()
        })
    }
    const sessions = host.svc('Sessions')
    sessions.Changed.Connect((s) => {
        if (host.observe(s)) queue()
    })
    // Route changes affect selection immediately. Refresh project and
    // session metadata separately so navigation need not wait for the network.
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
    // Share one layout observer between the sidebar and navigation. On
    // older hosts the sidebar also supplies its measured width
    // through windowMetrics.
    const store = preferences(ctx, changed)
    const layout = observeLayout(host, invalidate)
    const windowMetrics = { height: 0 }
    registerSidebar(ctx, host, changed, store, layout, windowMetrics)
    registerSettings(ctx, host, changed, store)
    registerNavigation(ctx, host, store, layout, changed, windowMetrics)
    task.spawn(host.refresh)
})
