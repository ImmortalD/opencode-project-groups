import { bindLanguage } from './i18n/index'
import plugin from '@opencode/plugin'
import { connect } from './services/host'
import { registerSidebar } from './sidebar/sidebar'
import { preferences } from './core/preferences'
import { registerSettings } from './settings/settings'
import { registerNavigation } from './navigation/navigation'
import { observeLayout } from './navigation/geometry'
const REFRESH_DELAY_SECONDS = 0.5

// Each window owns its host connections, measurements and render
// signals. Only values explicitly written through Store are shared.
export default plugin.defineWindow((ctx) => {
  const changed = ctx.CreateSignal<[]>()
  const data = ctx.CreateSignal<[]>()
  const shared = () => changed.Fire()
  bindLanguage(ctx, shared)
  // Session rows and settings previews share a snapshot. The timeline
  // listens to its own route and turn signals, not unrelated row updates.
  const host = connect(ctx, () => data.Fire())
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
    task.delay(REFRESH_DELAY_SECONDS, () => {
      queued = false
      return host.refresh()
    })
  }
  const sessions = host.svc('Sessions')
  sessions.Changed.Connect((s) => {
    if (s.serverId !== host.current()) return
    if (host.observe(s)) queue()
  })
  // Route changes affect selection immediately. Refresh project and
  // session metadata separately so navigation need not wait for the network.
  sessions.RoutedChanged.Connect(() => {
    data.Fire()
    queue()
  })
  let server = host.current()
  host.svc('Servers').Changed.Connect(() => {
    const next = host.current()
    if (next !== server) {
      server = next
      data.Fire()
    }
    queue()
  })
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
  const layout = observeLayout(host, shared)
  const windowMetrics = { height: 0 }
  registerSidebar(ctx, host, changed, data, store, layout, windowMetrics)
  registerSettings(ctx, host, changed, data, store)
  registerNavigation(ctx, host, store, layout, changed, windowMetrics)
  task.spawn(host.refresh)
})
