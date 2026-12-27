import { tr } from '../i18n/index'
import type { Host, Store, Row, ProjectRow, Placement } from '../types/types'
import { afterManualMove, reorder } from '../core/ordering'
import { projectKey, orderKey } from '../core/keys'
import { eligible } from '../core/query'

function relocation(host: Host, store: Store) {
    const pending = new Set()
    let confirmed = false
    return async function relocate(session: Row, target: ProjectRow, anchor: string, placement: Placement) {
        const server = session.serverId,
            dir = target.directory
        if (pending.has(session.key) || server !== host.current() || target.serverId !== server) return
        if (!dir) return host.notify(tr('move.noDirectory'))
        const api = host.svc('Server')
        pending.add(session.key)
        try {
            if (
                !confirmed &&
                !(await host.svc('Dialog').ConfirmAsync({
                    title: tr('move.confirm', { name: target.name }),
                    body: tr(
                        'move.description',
                        { title: session.title, dir },
                    ),
                    confirmLabel: tr('move.action'),
                    cancelLabel: tr('action.cancel'),
                }))
            )
                return
            const live = host.snapshot().sessions.find((x) => x.id === session.id)
            if (host.current() !== server || !live || live.projectId !== session.projectId || !api.CanWrite())
                return host.notify(tr('move.changed'))
            const res = await api.RequestAsync(
                'POST',
                '/api/session/' + api.EncodeUri(session.id) + '/move',
                { directory: dir },
                { server },
            )
            if (!res.ok) return host.notify(tr('move.failed', { reason: res.error || tr('move.rejected') }))
            confirmed = true
            const p = store.get(),
                orders = { ...p.orders },
                cfg = p.config.projects
            const source = orderKey(server, projectKey(server, session.projectId)),
                dest = orderKey(server, target.key)
            if (orders[source]) orders[source] = orders[source].filter((k) => k !== session.key)
            const items = eligible(target.children, cfg, 0, false, true, orders[dest])
            const keys = items.map((x) => x.key).filter((k) => k !== session.key)
            const ref = items.find((x) => x.key === anchor)
            orders[dest] = ref
                ? reorder([...keys, session.key], session.key, anchor, placement)
                : [session.key, ...keys]
            const projects = afterManualMove(cfg, session, ref)
            store.set({
                orders,
                config: { ...p.config, projects },
                folded: p.folded.filter((k) => k !== target.key),
            })
            await host.refresh()
            host.notify(tr('move.requested', { name: target.name }))
        } catch (e) {
            host.notify(tr('move.error', { reason: String(e instanceof Error ? e.message : e) }))
        } finally {
            pending.delete(session.key)
        }
    }
}
export { relocation }
