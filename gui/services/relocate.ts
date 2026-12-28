import { tr } from '../i18n/index'
import type { Host, Store, Row, ProjectRow, Placement } from '../types/types'
import { afterManualMove, reorder } from '../core/ordering'
import { projectKey, orderKey } from '../core/keys'
import { eligible } from '../core/query'

// Dragging across projects changes the server-side working
// directory. Keep a move in flight per session so repeated drops
// cannot issue overlapping requests for the same row.
function relocation(host: Host, store: Store) {
    const pending = new Set()
    let confirmed = false
    return async function relocate(session: Row, target: ProjectRow, anchor: string, placement: Placement) {
        const server = session.serverId,
            dir = target.directory
        // Both ends of the drag must belong to the current server. A draft
        // has no server-side identity to move, and a destination needs a
        // concrete directory.
        if (pending.has(session.key) || server !== host.current() || target.serverId !== server) return
        if (session.draftTab) return host.notify(tr('draft.move'))
        if (!dir) return host.notify(tr('move.noDirectory'))
        const api = host.svc('Server')
        pending.add(session.key)
        try {
            // Ask before the first successful move in this controller.
            // Cancellation or a rejected request must leave the warning enabled
            // for the next attempt.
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
            // Confirmation can outlive the source project membership. Check the
            // live session and write access again before committing any change.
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
            // Read preferences after the request finishes. Other settings may
            // have changed during the move, and a failed request must leave
            // both manual orders untouched.
            const p = store.get(),
                orders = { ...p.orders },
                cfg = p.config.projects
            const source = orderKey(server, projectKey(server, session.projectId)),
                dest = orderKey(server, target.key)
            if (orders[source]) orders[source] = orders[source].filter((k) => k !== session.key)
            // Construct the destination order from the complete project. Using
            // only visible targets here would discard the relative positions of
            // older or paginated sessions.
            const items = eligible(target.children, cfg, 0, false, true, orders[dest])
            const keys = items.map((x) => x.key).filter((k) => k !== session.key)
            const ref = items.find((x) => x.key === anchor)
            // A drop on the header has no session anchor and places the moved
            // row first. A row target instead supplies a precise before or
            // after position.
            orders[dest] = ref
                ? reorder([...keys, session.key], session.key, anchor, placement)
                : [session.key, ...keys]
            // Publish the new order, affected priority rule and open target
            // together so the next render can reveal the move at its intended position.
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
