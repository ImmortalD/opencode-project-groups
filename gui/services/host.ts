import { sessionKey } from '../core/keys'
import { tr } from '../i18n/index'
import type { Snapshot, Timing, SessionRow, Project } from '../types/types'
import { transition } from '../core/status'
import { connectInput } from './input'
interface ProjectInfo {
    id: string
    name?: string
    canonical?: string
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
interface EventData {
    sessionID?: string
    requestID?: string
    id?: string
    form?: EventData
}
function connect(ctx: WindowContext, invalidate: () => void) {
    const svc: WindowContext['GetService'] = ctx.GetService.bind(ctx)
    const api = svc('Server'),
        sessions = svc('Sessions'),
        tabs = svc('Tabs'),
        input = connectInput(ctx, invalidate)
    const current = () => svc('Servers').Current()
    const notify = (title: string) => svc('Toast').Show({ title })
    const empty = (server: string | null): Snapshot => ({ server, projects: [], sessions: [], loading: true })
    let state = empty(current()),
        generation = 0
    const live = new Map<string, Timing & { awaitingChange?: boolean }>()
    const removed = new Set()
    // GUI 1.15+ exposes Session.status. Keep V2 events for older hosts and API-only rows.
    const requests = new Map<string, Set<string>>(),
        outcomes = new Map<string, { error: boolean; generation: number }>()
    function onEvent({ serverId, type, data }: ServerEvent<EventData>) {
        if (serverId !== state.server || serverId !== current()) return
        const item = type === 'form.created' ? data?.form : data
        const id = item?.sessionID
        if (!id || removed.has(sessionKey(serverId, id))) return
        if (type.startsWith('session.execution.')) {
            requests.delete(id)
            outcomes.set(id, { error: type === 'session.execution.failed', generation })
        } else {
            const request = type === 'permission.replied' ? item?.requestID : item?.id
            if (!request) return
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
    function flags(row: SessionRow) {
        const { id, status, busy } = row
        if (status != null)
            return {
                ...row,
                pending: status === 'waiting-permission' || status === 'waiting-question',
                error: status === 'error',
            }
        const pending = requests.has(id)
        return {
            ...row,
            pending,
            error: !pending && (outcomes.get(id)?.error ?? (!busy && row.outcome === 'failed')),
        }
    }
    function updateTiming(s: Session, routed: Session | null | undefined, awaitingChange = false) {
        const key = sessionKey(s.serverId, s.id)
        const old = live.get(key)
        const active = !!routed && routed.id === s.id && routed.serverId === s.serverId
        const next = transition(old, { busy: s.busy, active }, svc('System').Now())
        live.set(key, { ...next, awaitingChange })
        return next
    }
    function observe(s: Session) {
        const old = live.get(sessionKey(s.serverId, s.id))
        const changed = old?.busy !== s.busy || !!old?.awaitingChange
        updateTiming(s, sessions.Routed())
        invalidate()
        return changed
    }
    async function read<T>(path: string, server: string) {
        const res = await api.RequestAsync<T>('GET', path, undefined, { server })
        if (!res.ok) throw Error(res.error || tr('error.load'))
        if (!res.json) throw Error(tr('error.load'))
        return res.json
    }
    async function refresh() {
        const server = current(),
            token = ++generation
        if (server !== state.server) {
            requests.clear()
            outcomes.clear()
            state = empty(server)
        }
        if (!server) {
            state = { ...empty(null), loading: false, error: tr('error.disconnected') }
            invalidate()
            return
        }
        const stale = () => generation !== token || current() !== server
        try {
            const list = await read<ProjectInfo[]>('/api/project', server)
            if (stale()) return
            if (!Array.isArray(list)) throw Error(tr('error.load'))
            const projects = list
                .filter((p) => typeof p?.id === 'string')
                .map((p) => ({ ...p, directory: p.canonical, serverId: server }))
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
                if (rows.size === before) break
                cursor = typeof page.cursor?.next === 'string' ? page.cursor.next : ''
            } while (cursor)
            for (const id of rows.keys()) removed.delete(sessionKey(server, id))
            // 请求发出后到达的执行事件比本次响应更新，不能被旧结果覆盖。
            for (const [id, event] of outcomes)
                if (event.generation < token && rows.get(id)?.outcome != null) outcomes.delete(id)
            state = { server, projects, sessions: Array.from(rows.values()), loading: false }
            for (const x of state.sessions) {
                const k = sessionKey(server, x.id)
                const previous = live.get(k)
                if (previous && previous.busy !== x.busy) continue
                // 上一轮的请求可能在新一轮开始后才返回，不能把计时起点往前移。
                if (x.busy && previous?.started != null && previous.started > (x.started ?? 0)) continue
                live.set(k, { busy: x.busy, started: x.started, duration: x.duration })
            }
        } catch (e) {
            if (!stale()) state = { ...state, loading: false, error: String(e instanceof Error ? e.message : e) }
        }
        invalidate()
    }
    function snapshot(): Snapshot {
        const server = current()
        if (!server || state.server !== server)
            return server ? empty(server) : { ...empty(null), error: tr('error.disconnected') }
        const rows = new Map(state.sessions.map((x) => [x.id, x]))
        const active = sessions.Routed()
        for (const s of sessions.List({ server })) {
            if (s.serverId !== server || s.parentId || removed.has(sessionKey(server, s.id))) continue
            const prev = rows.get(s.id)
            if (
                !prev &&
                !state.loading &&
                !state.error &&
                !s.busy &&
                !(active?.id === s.id && active.serverId === server)
            )
                continue
            let timing = live.get(sessionKey(server, s.id))
            // List 可能先于 Changed 反映新一轮运行；先计时，仍让随后的通知触发列表刷新。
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
        return {
            ...state,
            active: active?.serverId === server ? active.id : null,
            sessions: Array.from(rows.values(), flags)
                .map((x) => ({ ...x, input: input.has(x.serverId, x.id) }))
                .sort((a, b) => (b.updated || 0) - (a.updated || 0)),
        }
    }
    function open(row: SessionRow) {
        if (row.serverId !== current()) return false
        const ok = tabs.Open({ server: row.serverId, sessionId: row.id })
        if (!ok) notify(tr('error.open'))
        return !!ok
    }
    function create(project?: Project | null) {
        const server = current()
        if (!server || (project && project.serverId !== server)) return
        const ok = tabs.Open({ server, directory: project?.directory ?? undefined })
        if (!ok) notify(tr('error.createDraft'))
        return ok
    }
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
            if (current() !== server) return null
            const id = tabs.Open({ server, directory: res.json.directory })
            if (!id) throw Error(tr('error.openDraft'))
            return id
        } catch (e) {
            notify(tr('error.chat', { reason: String(e instanceof Error ? e.message : e) }))
            return null
        }
    }
    function remove(key: string) {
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
