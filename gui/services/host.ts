import { sessionKey } from '../core/keys'
import { tr } from '../i18n/index'
import type { Snapshot, Timing, SessionRow, Project } from '../types/types'
import { transition, waiting } from '../core/status'
import { runTimers, waitingParents } from './run-timers'
import { directoryKey } from '../core/groups'
import { connectInput } from './input'

// These interfaces describe only the REST fields consumed by the
// sidebar. The native session list uses a different shape and can
// include newer local changes.
interface ProjectInfo {
    id: string
    name?: string
    canonical?: string
    sandboxes?: string[]
}
interface SessionInfo {
    id: string
    title: string
    parentID?: string
    projectID?: string
    location?: { directory?: string }
    outcome?: string
    time?: Partial<Record<'created' | 'updated' | 'busy' | 'idle' | 'archived' | 'viewed', number>>
}
interface Page {
    data: SessionInfo[]
    cursor?: { next?: string }
}

// Form creation nests its request metadata. Replies and execution
// events expose their session identifier directly on the payload.
interface EventData {
    sessionID?: string
    requestID?: string
    id?: string
    form?: EventData
}

// Compare only sidebar inputs. Streaming tokens and cost changes
// also advance the host version but do not necessarily change
// any visible row.
function sameSession(a: SessionRow, b: SessionRow) {
    return (
        a.id === b.id && a.serverId === b.serverId && a.title === b.title &&
        a.projectId === b.projectId && a.directory === b.directory && a.parentId === b.parentId &&
        a.busy === b.busy && a.status === b.status && a.created === b.created && a.updated === b.updated &&
        a.archived === b.archived && a.idle === b.idle && a.outcome === b.outcome &&
        a.started === b.started && a.duration === b.duration && a.unread === b.unread
    )
}

// A successful response must clear previous loading and error
// indicators even if the data is unchanged. Compare ordered items
// because their order can break sorting ties.
function sameResponse(a: Snapshot, b: Snapshot) {
    if (a.loading || a.error != null || a.server !== b.server) return false
    if (a.projects.length !== b.projects.length || a.sessions.length !== b.sessions.length) return false
    return (
        a.projects.every((p, i) => {
            const next = b.projects[i]
            return p.id === next.id && p.directory === next.directory && p.name === next.name &&
                (p.sandboxes?.length ?? 0) === (next.sandboxes?.length ?? 0) &&
                (p.sandboxes ?? []).every((path, j) => path === next.sandboxes?.[j])
        }) &&
        a.sessions.every((s, i) => sameSession(s, b.sessions[i]))
    )
}

// The last display keeps both an ordered copy for list comparison
// and an ID index for individual notifications. Neither replaces
// the authoritative API snapshot.
type Display = { list: Session[]; byId: Map<string, Session>; data: Snapshot }
function matchesDisplay(last: Display, server: string, active: string | null, list: Session[]) {
    if (last.data.server !== server || last.data.active !== active || list.length !== last.list.length) return false
    return list.every((s, i) => sameSession(s, last.list[i]))
}

// Combine paginated server history, live Desktop sessions and
// window-local timing. Invalidate the presentation separately from
// starting a network refresh.
function connect(ctx: WindowContext, notifyChange: () => void) {
    let display: Display | undefined
    function invalidate() {
        display = undefined
        notifyChange()
    }
    const svc: WindowContext['GetService'] = ctx.GetService.bind(ctx)
    const api = svc('Server'),
        sessions = svc('Sessions'),
        tabs = svc('Tabs'),
        input = connectInput(ctx, invalidate)
    const timers = runTimers(ctx)
    const current = () => svc('Servers').Current()
    const notify = (title: string) => svc('Toast').Show({ title })
    const empty = (server: string | null): Snapshot => ({ server, projects: [], sessions: [], loading: true })
    let state = empty(current()),
        generation = 0
    // Live timing can arrive ahead of the next API page. Removed keys
    // suppress stale native rows after an archive or deletion until the
    // server lists them again.
    const live = new Map<string, Timing & { awaitingChange?: boolean }>()
    const removed = new Set()
    // GUI 1.15+ exposes Session.status. Keep V2 events for older hosts and API-only rows.
    const requests = new Map<string, Set<string>>(),
        outcomes = new Map<string, { error: boolean; generation: number }>()
    function onEvent({ serverId, type, data }: ServerEvent<EventData>) {
        // During a server switch the selected server and loaded snapshot
        // may temporarily disagree. A request belongs here only when both
        // identify its source.
        if (serverId !== state.server || serverId !== current()) return
        const item = type === 'form.created' ? data?.form : data
        const id = item?.sessionID
        if (!id || removed.has(sessionKey(serverId, id))) return
        // Execution boundaries end pending requests for this run. Record
        // the refresh generation so an older response cannot undo the newer
        // execution outcome.
        if (type.startsWith('session.execution.')) {
            requests.delete(id)
            outcomes.set(id, { error: type === 'session.execution.failed', generation })
        } else {
            const request = type === 'permission.replied' ? item?.requestID : item?.id
            if (!request) return
            // Permission and form IDs are independent. Track each outstanding
            // request so answering one prompt cannot clear a second outstanding wait.
            const key = type.split('.')[0] + ':' + request
            const pending = requests.get(id) || new Set()
            if (type === 'permission.asked' || type === 'form.created') pending.add(key)
            else pending.delete(key)
            if (pending.size) requests.set(id, pending)
            else requests.delete(id)
        }
        invalidate()
    }
    for (const type of [
        'permission.asked',
        'permission.replied',
        'form.created',
        'form.replied',
        'form.cancelled',
        'session.execution.started',
        'session.execution.failed',
        'session.execution.succeeded',
        'session.execution.interrupted',
    ]) {
        api?.OnEvent?.(type)?.Connect(onEvent)
    }
    function flags(row: SessionRow, childWaiting: boolean, now: number) {
        const { id, status, busy } = row
        // Some hosts propagate a child wait to its parent. When a child has
        // a known request, require evidence of a separate parent request
        // before freezing the parent timer.
        const ownRequest = requests.has(id)
        const ownWait = status == null ? ownRequest : waiting(status) && (ownRequest || !childWaiting)
        const pending = ownWait || childWaiting
        const result = {
            ...row,
            pending,
            // Prefer live GUI status. Without it, a historical failure counts
            // only after execution has stopped and no request is waiting for attention.
            error: status != null ? status === 'error' :
                !pending && (outcomes.get(id)?.error ?? (!busy && row.outcome === 'failed')),
        }
        // A loading snapshot may temporarily lack a busy flag. Do not
        // finalize a restored timer until there is a reliable idle observation.
        if (!row.parentId && (!state.loading || busy)) timers.apply(result, ownWait, now)
        return result
    }

    // Bind active state to the full server and session pair. Matching
    // only the session ID could mark a reply as read in another
    // server's window.
    function updateTiming(s: Session, routed: Session | null | undefined, awaitingChange = false) {
        const key = sessionKey(s.serverId, s.id)
        const old = live.get(key)
        const active = !!routed && routed.id === s.id && routed.serverId === s.serverId
        const now = svc('System').Now()
        const next = transition(old, { busy: s.busy, active }, now)
        if (s.busy && old?.busy === false) {
            const idle = state.sessions.find((row) => row.id === s.id && row.serverId === s.serverId)?.idle
            next.started = timers.resumeStart(key, idle) ?? next.started
        }
        // Another run can start before the sidebar renders the idle state.
        // Finalize the previous interval here to keep its pause history out
        // of the new run.
        if (!s.parentId && old?.busy && !s.busy) {
            timers.apply({ ...s, started: old.started, idle: now }, false, now)
            timers.save()
        }
        live.set(key, { ...next, awaitingChange })
        display = undefined
        return next
    }
    function observe(s: Session) {
        const old = live.get(sessionKey(s.serverId, s.id))
        const changed = old?.busy !== s.busy || !!old?.awaitingChange
        const routed = sessions.Routed()
        const shown = display?.byId.get(s.id)
        const active = routed?.serverId === s.serverId && routed.id === s.id
        // Compare against the last displayed list. A notification can
        // arrive before List catches up, so comparing only consecutive
        // events could suppress the first usable update.
        if (!changed && shown && sameSession(shown, s) && (!active || old?.unread === false) &&
            display?.data.active === (routed?.serverId === s.serverId ? routed.id : null)) return false
        updateTiming(s, routed)
        invalidate()
        return changed
    }
    async function read<T>(path: string, server: string) {
        const res = await api.RequestAsync<T>('GET', path, undefined, { server })
        if (!res.ok) throw Error(res.error || tr('error.load'))
        if (!res.json) throw Error(tr('error.load'))
        return res.json
    }

    // Fetch into temporary collections and publish the pages together.
    // This keeps partially loaded groups from replacing a complete list
    // on every page boundary.
    async function refresh() {
        const server = current(),
            token = ++generation
        if (server !== state.server) {
            display = undefined
            requests.clear()
            outcomes.clear()
            state = empty(server)
        }
        if (!server) {
            state = { ...empty(null), loading: false, error: tr('error.disconnected') }
            invalidate()
            return
        }
        // A newer refresh can supersede this one even on the same server.
        // Check the generation after every await and before displaying
        // a late error.
        const stale = () => generation !== token || current() !== server
        try {
            const list = await read<ProjectInfo[]>('/api/project', server)
            if (stale()) return
            if (!Array.isArray(list)) throw Error(tr('error.load'))
            const projects = list
                .filter((p) => typeof p?.id === 'string')
                .map((p) => ({ ...p, directory: p.canonical, serverId: server }))
            // Sessions can move between pages while the list is being fetched.
            // Index by ID to absorb overlapping results without inflating group counts.
            const rows = new Map<string, SessionRow>()
            let cursor = ''
            do {
                const page = await read<Page>(
                    '/api/session?archived=false&limit=100' + (cursor ? '&cursor=' + api.EncodeUri(cursor) : ''),
                    server,
                )
                if (stale()) return
                const before = rows.size
                if (!Array.isArray(page.data)) throw Error(tr('error.load'))
                for (const r of page.data) {
                    if (typeof r?.id !== 'string') continue
                    const t = r.time || {}
                    rows.set(r.id, {
                        id: r.id,
                        title: typeof r.title === 'string' ? r.title : '',
                        serverId: server,
                        parentId: r.parentID,
                        projectId: r.projectID,
                        directory: r.location?.directory,
                        created: t.created,
                        updated: t.updated,
                        // Busy and idle are timestamps of the latest transitions. A later
                        // start means the run is still in progress; a duration requires
                        // a matching end.
                        busy: (t.busy ?? 0) > (t.idle || 0),
                        started: t.busy,
                        idle: t.idle,
                        archived: !!t.archived,
                        outcome: r.outcome,
                        unread: (t.idle ?? 0) > (t.viewed || 0),
                        duration:
                            t.idle != null && t.busy != null && t.idle >= t.busy ? t.idle - t.busy : undefined,
                    })
                }
                // An unchanged map size means the page supplied no new sessions.
                // Stop even if the server returns another cursor for the same data.
                if (rows.size === before) break
                cursor = typeof page.cursor?.next === 'string' ? page.cursor.next : ''
            } while (cursor)
            const beforeRefresh = state
            let adjusted = false
            for (const id of rows.keys()) if (removed.delete(sessionKey(server, id))) adjusted = true
            // Execution events observed since the request began are newer than
            // this response. Retire only earlier outcomes confirmed by the server.
            for (const [id, event] of outcomes)
                if (event.generation < token && rows.get(id)?.outcome != null) {
                    outcomes.delete(id)
                    adjusted = true
                }
            state = { server, projects, sessions: Array.from(rows.values()), loading: false }
            for (const x of state.sessions) {
                const k = sessionKey(server, x.id)
                const previous = live.get(k)
                if (previous && previous.busy !== x.busy) continue
                // A delayed response can still describe an earlier run. Never move
                // a known start backwards while the session is busy.
                if (x.busy && previous?.started != null && previous.started > (x.started ?? 0)) continue
                if (!previous || previous.started !== x.started || previous.duration !== x.duration ||
                    previous.unread !== undefined) adjusted = true
                live.set(k, { busy: x.busy, started: x.started, duration: x.duration })
            }
            // Finish timing and outcome reconciliation before comparing data.
            // Skip the redraw only when both the API response and the native
            // list still match.
            if (display && !adjusted && sameResponse(beforeRefresh, state)) {
                const active = sessions.Routed()
                const activeId = active?.serverId === server ? active.id : null
                if (matchesDisplay(display, server, activeId, sessions.List({ server }))) return
            }
        } catch (e) {
            if (!stale()) state = { ...state, loading: false, error: String(e instanceof Error ? e.message : e) }
        }
        invalidate()
    }

    // Rendering may reuse an unchanged snapshot. Commands request a
    // fresh merge because dialogs and menus can remain open across
    // several changes.
    function snapshot(forDisplay = false): Snapshot {
        const server = current()
        if (!server || state.server !== server)
            return server ? empty(server) : { ...empty(null), error: tr('error.disconnected') }
        const active = sessions.Routed()
        const activeId = active?.serverId === server ? active.id : null
        const list = sessions.List({ server })
        // List can change before Changed fires. Recheck the live rows even
        // when there is a cached presentation for this server.
        const last = display
        if (forDisplay && last && matchesDisplay(last, server, activeId, list)) return last.data
        const rows = new Map(state.sessions.map((x) => [x.id, x]))
        for (const s of list) {
            if (s.serverId !== server || removed.has(sessionKey(server, s.id))) continue
            const prev = rows.get(s.id)
            // Keep children available for waiting-state propagation. A partial
            // native record must not lose its parent and appear as a separate
            // top-level session.
            if (s.parentId || prev?.parentId) {
                rows.set(s.id, { ...prev, ...s, parentId: s.parentId ?? prev?.parentId })
                continue
            }
            // After a successful full refresh, an idle native entry missing
            // from the API may be stale. Keep active and running sessions
            // visible while the API catches up.
            if (
                !prev &&
                !state.loading &&
                !state.error &&
                !s.busy &&
                !(active?.id === s.id && active.serverId === server)
            )
                continue
            let timing = live.get(sessionKey(server, s.id))
            // Start timing immediately if List reveals a new run first. The
            // later notification must still trigger a refresh of the server metadata.
            if (s.busy && timing?.busy === false) timing = updateTiming(s, active, true)
            rows.set(s.id, {
                ...prev,
                ...s,
                projectId: s.projectId ?? prev?.projectId,
                unread: timing?.unread ?? prev?.unread,
                duration: s.busy ? undefined : timing?.duration ?? prev?.duration,
                started: timing?.started ?? (s.busy && !prev?.busy ? undefined : prev?.started),
            })
        }
        // Resolve ancestor waits only after merging both sources. A parent
        // and its waiting descendant can come from different pages or native tabs.
        const parents = waitingParents(rows, requests)
        const now = svc('System').Now()
        const data = {
            ...state,
            active: activeId,
            sessions: Array.from(rows.values(), (row) => flags(row, parents.has(row.id), now))
                .map((x) => ({ ...x, input: input.has(x.serverId, x.id) }))
                .sort((a, b) => (b.updated || 0) - (a.updated || 0)),
        }
        timers.save()
        // Copy native rows before caching. Desktop can mutate the same
        // object in place, which would otherwise make a rename compare
        // equal to its previous value.
        if (forDisplay) {
            const copy = list.map((s) => ({ ...s }))
            display = { list: copy, byId: new Map(copy.map((s) => [s.id, s])), data }
        }
        return data
    }

    // Focus the original draft tab so Desktop restores its composer and
    // attachments. Opening another tab for its directory would create a
    // distinct draft.
    function open(row: SessionRow) {
        if (row.serverId !== current()) return false
        if (row.draftTab) {
            tabs.Focus(row.draftTab)
            return true
        }
        const ok = tabs.Open({ server: row.serverId, sessionId: row.id })
        if (!ok) notify(tr('error.open'))
        return !!ok
    }
    function create(project?: Project | null) {
        const server = current()
        if (!server || (project && project.serverId !== server)) return
        let directory = project?.directory ?? undefined
        if (project) {
            // Prefer the path spelling already recognized by Desktop. Windows
            // drive letters and separators can differ even when two strings
            // name the same directory.
            const root = directoryKey(directory)
            const known = sessions.List({ server }).find((s) =>
                s.serverId === server && s.projectId === project.id && !s.parentId && s.directory &&
                (!root || directoryKey(s.directory) === root),
            )
            directory = known?.directory || directory
            if (!directory) {
                notify(tr('error.createDraft'))
                return
            }
        }
        const ok = tabs.Open({ server, directory })
        if (!ok) notify(tr('error.createDraft'))
        return ok
    }

    // Standalone chats need a scratch directory issued by the active
    // server. Opening a tab without it could attach the draft to the
    // default project.
    async function createChat() {
        const server = current()
        if (!server) return null
        try {
            const res = await api.RequestAsync<{ directory?: string }>(
                'POST',
                '/api/experimental/location/scratch',
                undefined,
                { server },
            )
            if (!res.ok || typeof res.json?.directory !== 'string' || !res.json.directory)
                throw Error(tr('error.scratch'))
            // The user may switch servers while the directory is being created.
            // A path returned by one server has no meaning on another.
            if (current() !== server) return null
            const id = tabs.Open({ server, directory: res.json.directory })
            if (!id) throw Error(tr('error.openDraft'))
            return id
        } catch (e) {
            notify(tr('error.chat', { reason: String(e instanceof Error ? e.message : e) }))
            return null
        }
    }

    // Remove transient execution state with the row. Late native events
    // must not recreate a pending badge or timer for a deleted session.
    function remove(key: string) {
        timers.remove(key)
        timers.save()
        removed.add(key)
        const prefix = state.server + ':'
        if (key.startsWith(prefix)) {
            requests.delete(key.slice(prefix.length))
            outcomes.delete(key.slice(prefix.length))
        }
        state.sessions = state.sessions.filter((x) => sessionKey(x.serverId, x.id) !== key)
        invalidate()
    }
    return { snapshot, refresh, current, open, create, createChat, notify, svc, observe, remove, input }
}
export { connect }
