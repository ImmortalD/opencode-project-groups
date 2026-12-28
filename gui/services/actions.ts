import { tr, confirmation } from '../i18n/index'
import { GROUP, STATUS, isPriority, isStatusGroup } from '../constants/groups'
import { SORT, FORMAT, option } from '../constants/options'
import type { Host, Store, Row, SessionRow, ProjectRow, Point, Flag, Config, Group } from '../types/types'
import { execute } from '../core/batch'
import { sorts, formats } from '../core/query'
import { groups, labels, hasProject, directoryKey } from '../core/groups'
import type { BatchHost } from '../core/batch'
import { toggle } from '../core/preferences'
const item = (id: string, title: string, checked?: boolean): MenuEntry => ({ id, title, checked })
const sep: MenuEntry = { kind: 'separator' }
const sub = (title: string, children: MenuEntry[]): MenuEntry => ({ title, children })

function actions(host: Host, store: Store) {
    const { svc, current, notify } = host
    // An ID check alone misses a switch from A to B and back while a
    // request is pending. Count actual changes of server, ignoring
    // health updates for the current one.
    let activeServer = current()
    let serverRevision = 0
    svc('Servers').Changed.Connect(() => {
        const next = current()
        if (next === activeServer) return
        activeServer = next
        serverRevision++
    })
    const dialog = () => svc('Dialog')
    // Closing a draft discards unsent text and attachments. Use the
    // destructive warning even when the same action on an ordinary tab
    // would be reversible.
    const confirm = (action: string, n: number, drafts = false) => {
        const del = action === 'delete',
            label = del ? tr('action.delete') : action === 'close' ? tr('action.close') : tr('action.archive')
        return dialog().ConfirmAsync({
            title: confirmation(label, n),
            body: drafts ? tr('draft.warning') : del ? tr('delete.warning') : tr('archive.warning'),
            confirmLabel: label,
            cancelLabel: tr('action.cancel'),
            destructive: del || drafts,
        })
    }

    // Merge one flag into the latest store value. Pinning, read
    // overrides and temporary hiding can coexist on the same session.
    function flag(key: string, patch: Flag) {
        const flags = store.get().flags
        store.set({ flags: { ...flags, [key]: { ...flags[key], ...patch } } })
    }

    // Acknowledge unread state only after Desktop accepts the open
    // request. A failed open must leave the reply discoverable.
    function opened(x: Row) {
        if (host.open(x) && x.unread) flag(x.key, { unread: false, idle: x.idle || 0 })
    }

    // A tab can acquire a session ID while a dialog is open. Recheck
    // the original tab and server before applying any draft-only operation.
    function liveDraft(x: SessionRow) {
        return current() === x.serverId && svc('Tabs').List().some((t) =>
            t.id === x.draftTab && t.server === x.serverId && t.kind === 'draft' && !t.sessionId)
    }
    async function closeDraft(x: Row) {
        if (x.draftTab && await confirm('close', 1, true) && liveDraft(x)) svc('Tabs').Close(x.draftTab)
    }

    // Use the same executor for a single context-menu action and a
    // batch. Capture the starting server revision once so a later
    // switch invalidates the remaining writes.
    async function run(rows: Row[], selected: string[], action: string, recheck?: BatchHost['recheck']) {
        const server = rows[0]?.serverId
        const revision = serverRevision
        const currentForRun = () => (revision === serverRevision ? current() : null)
        const index = new Map(rows.map((x) => [x.key, x]))
        let mutated = false
        const operations: BatchHost = {
            current: currentForRun,
            confirm: (kind, n) => confirm(kind, n, selected.some((key) => !!index.get(key)?.draftTab)),
            apply: async (key, kind) => {
                const x = index.get(key)
                if (!x) return false
                // Unsent tabs have no server session. Keep their synthetic IDs away
                // from every session endpoint, including rename and read requests.
                if (x.draftTab) {
                    if (!liveDraft(x)) return false
                    if (kind === 'delete') svc('Tabs').Close(x.draftTab)
                    else if (kind === 'read' || kind === 'unread') flag(key, { unread: kind === 'unread' })
                    else if (kind === 'rename') {
                        // The prompt can outlive the draft. Verify its identity again
                        // before storing a local title so a sent session never inherits
                        // a late edit.
                        const title = await dialog().PromptAsync({ title: tr('draft.rename'), initial: x.title })
                        if (!liveDraft(x) || currentForRun() !== server) return false
                        if (title?.trim()) flag(key, { draftTitle: title.trim() })
                    } else return false
                    return true
                }
                const api = svc('Server')
                const url = '/api/session/' + api.EncodeUri(x.id)
                // The caller may have waited for a prompt since choosing the
                // action. Check write access at the request boundary and bind the
                // request to the original server.
                const send = async (method: HttpMethod, body?: unknown, suffix = '') => {
                    if (currentForRun() !== server || !api.CanWrite()) return false
                    const response = await api.RequestAsync(method, url + suffix, body, { server })
                    if (response.ok) mutated = true
                    return response.ok
                }
                // Marking read acknowledges a specific completed reply on the
                // server. A manual unread choice is local and expires when a
                // newer reply arrives.
                if (kind === 'read' || kind === 'unread') {
                    if (kind === 'read' && x.idle && !(await send('POST', { idle: x.idle }, '/view'))) return false
                    flag(key, { unread: kind === 'unread', idle: x.idle || 0 })
                    return true
                }
                if (kind === 'rename') {
                    const title = await dialog().PromptAsync({ title: tr('action.rename'), initial: x.title })
                    if (!title?.trim()) return true
                    return send('PATCH', { title: title.trim() })
                }
                // Remove the row only after a successful response. Failed targets
                // remain available for retry even if other rows in the batch succeeded.
                if (kind === 'archive' || kind === 'delete') {
                    const ok = kind === 'archive' ? await send('PATCH', { archived: true }) : await send('DELETE')
                    if (ok) host.remove(key)
                    return ok
                }
                return false
            },
        }
        // Wait until the batch finishes before fetching fresh pages. Local
        // flag changes and draft operations have no server data to refresh.
        if (recheck) operations.recheck = recheck
        const result = await execute({ server, keys: Array.from(index.keys()) }, selected, action, operations)
        if (mutated) await host.refresh()
        if (result.failed.length)
            notify(tr('batch.failed', { count: result.failed.length }))
        return result
    }

    // Close tabs using session IDs for persisted conversations and tab
    // IDs for drafts. A project can have both kinds open at the same time.
    async function closeRows(rows: (SessionRow & { key?: string })[], project?: ProjectRow) {
        const tabs = svc('Tabs'),
            server = current()
        const ids = new Set(rows.filter((x) => !x.draftTab).map((x) => x.id))
        const drafts = new Set(rows.map((x) => x.draftTab).filter(Boolean))
        const directory = directoryKey(project?.directory)
        // A native draft can exist before it appears in the session
        // snapshot. Include matching project tabs in the warning and
        // restrict the lookup to this server.
        if (directory) {
            for (const t of tabs.List())
                if (t.server === server && !t.sessionId && directoryKey(t.directory) === directory) drafts.add(t.id)
        }
        if (drafts.size && (!(await confirm('close', rows.length, true)) || server !== current())) return
        // Read the tabs again after confirmation. A draft sent in the
        // meantime now has a session ID and must no longer match its
        // old draft target.
        for (const t of tabs.List()) {
            if (t.server !== server) continue
            if (t.sessionId ? ids.has(t.sessionId) : drafts.has(t.id)) tabs.Close(t.id)
        }
        // Closing a project hides its entire tree, including later
        // snapshots. Closing individual sessions records local flags
        // without archiving them on the server.
        const p = store.get()
        if (project) {
            store.set({ closedProjects: Array.from(new Set([...p.closedProjects, project.key])) })
        } else {
            const flags = { ...p.flags }
            for (const row of rows) if (row.key && !row.draftTab) flags[row.key] = { ...flags[row.key], closed: true }
            store.set({ flags })
        }
    }
    async function projectMenu(e: Partial<Point>, project: ProjectRow) {
        const id = await svc('Menu').OpenAsync({
            x: e.x,
            y: e.y,
            items: [
                { ...item('explorer', tr('project.explorer')), icon: 'folder' },
                sep,
                { ...item('copy-path', tr('project.copyPath')), icon: 'copy' },
                sep,
                item('close-project', tr('action.close')),
            ],
        })
        if (!id || project.serverId !== current()) return
        // Collect the project's current sessions after the menu resolves.
        // The visible page alone would miss collapsed and paginated tabs.
        if (id === 'close-project') {
            const rows = host.snapshot().sessions.filter((s) => s.projectId === project.id)
            return closeRows(rows, project)
        }
        const path = project.directory
        if (!path) return notify(tr('project.pathUnavailable'))
        if (id === 'copy-path') {
            try {
                svc('System').CopyText(path)
            } catch {
                return notify(tr('project.copyFailed'))
            }
            return notify(tr('project.copied'))
        }
        if (id !== 'explorer') return
        // Explorer can interpret only local Windows paths here. Reject
        // remote directories even when their spelling resembles a local drive.
        if (!svc('Server').IsLocal() || !/^[A-Za-z]:[\\/]/.test(path))
            return notify(tr('project.localOnly'))
        // Use a directory-only path and pass it as a single argument without a shell.
        const dir = path.replace(/\//g, '\\').replace(/\\+$/, '') + '\\.'
        try {
            if (svc('Process').Spawn({ program: 'explorer.exe', args: [dir] })) return
        } catch {}
        notify(tr('project.openFailed'))
    }

    // Build commands for the row under the pointer. Its list supplies
    // the ordering for relative actions such as closing everything below it.
    async function menu(e: Partial<Point>, x: Row, sorted: Row[]) {
        const options = [
            item('rename', tr(x.draftTab ? 'draft.rename' : 'action.rename')),
            item('pin', x.pin ? tr('session.unpin') : tr('session.pin')),
            item(x.unread ? 'read' : 'unread', x.unread ? tr('session.markRead') : tr('session.markUnread')),
            sep,
            sub(tr('action.copy'), [
                ...(!x.draftTab ? [item('copy-id', tr('session.id'))] : []),
                item('copy-title', tr('session.title')),
                ...(hasProject(x.projectId) ? [item('copy-projectId', tr('project.id'))] : []),
            ]),
            sep,
            item('close', tr('tab.close')),
            item('others', tr('tab.closeOthers')),
            item('below', tr('tab.closeBelow')),
            sep,
            ...(!x.draftTab ? [sub(tr('session.hide'), [item('hide', tr('session.hideUntilReply')), item('archive', tr('action.archive'))])] : []),
            { ...item('delete', tr('session.delete')), danger: true },
        ]
        const id = await svc('Menu').OpenAsync({ x: e.x, y: e.y, items: options })
        if (!id || x.serverId !== current() || (x.draftTab && !liveDraft(x))) return
        if (id.startsWith('copy-'))
            return svc('System').CopyText(x[id.slice(5) as 'id' | 'title' | 'projectId'] ?? '')
        if (id === 'pin') return flag(x.key, { pin: !x.pin })
        if (id === 'hide') return flag(x.key, { hidden: true, idle: x.idle || 0 })
        // Preserve the ordering the user saw when opening the menu, but
        // verify that both the anchor and each candidate still belong to
        // the same project.
        if (['close', 'others', 'below'].includes(id)) {
            const live = new Map(host.snapshot().sessions.map((s) => [s.id, s]))
            const pos = sorted.findIndex((row) => row.key === x.key)
            if (pos < 0 || !live.has(x.id) || live.get(x.id)?.projectId !== x.projectId) return
            const targets = sorted.filter((row, i) => {
                const s = live.get(row.id)
                if (
                    !s ||
                    row.serverId !== x.serverId ||
                    row.projectId !== x.projectId ||
                    s.projectId !== x.projectId
                )
                    return false
                return id === 'close' ? i === pos : id === 'others' ? i !== pos : i > pos
            })
            return closeRows(targets)
        }
        return run([x], [x.key], id)
    }

    // Quick settings share the same reducer as the full settings page.
    // This keeps resets, manual-order cleanup and time field
    // constraints consistent.
    async function quick(only: Group, anchorKey: string) {
        const c = store.get().config[only]
        const choices = (field: 'format' | 'sort', options: [number, string][]) =>
            options.map(([value, name]) => item(field + value, name, c[field] === value))
        const options = [
            sub(tr('sort.title'), choices('sort', sorts())),
        ]
        if (!isStatusGroup(only))
            options.push({
                title: tr('sort.priority'),
                detail:
                    c.priority.map((k) => (k === STATUS.INPUT ? tr('status.input') : labels[k])).join(' → ') ||
                    tr('common.none'),
                children: [
                    item(STATUS.RUNNING, tr('sort.runningFirst'), c.priority.includes(STATUS.RUNNING)),
                    item(STATUS.UNREAD, tr('sort.unreadFirst'), c.priority.includes(STATUS.UNREAD)),
                    item(STATUS.INPUT, tr('sort.inputFirst'), c.priority.includes(STATUS.INPUT)),
                    item('none', tr('sort.clearPriority'), !c.priority.length),
                ],
            })
        const fields = [
            ['line', tr('time.show')],
            ['created', tr('time.created')],
            ['updated', tr('time.updated')],
        ]
        if (only !== GROUP.RUNNING) fields.unshift(['unreadDuration', tr('time.showLast')])
        if (only !== GROUP.UNREAD) fields.unshift(['duration', tr('time.showRunning')])
        options.push(
            sub(
                tr('session.details'),
                fields.map(([k, n]) => item(k, n, !!c[k as keyof Config])),
            ),
            sub(tr('time.format'), choices('format', formats())),
            sep,
            item('settings', tr('settings.open')),
        )
        if (only === GROUP.PROJECTS)
            options.push(item('expand', tr('project.expandAll')), item('collapse', tr('project.collapseAll')))
        options.push(sep, item('reset', tr('group.reset')))
        const id = await svc('Menu').OpenAsync({ anchorKey, items: options })
        if (!id) return
        if (id === 'settings') return svc('Layout').OpenSettings('groups')
        if (id === 'reset') return store.dispatch({ only, reset: true })
        // Expand or collapse the current server's project rows together.
        // Preserve unrelated groups and project keys belonging to other servers.
        if (id === 'expand' || id === 'collapse') {
            const keys = groups(host.snapshot()).projects.map((x) => x.key)
            const folded = store.get().folded.filter((k) => k !== GROUP.PROJECTS && !keys.includes(k))
            return store.set({ folded: id === 'collapse' ? [...folded, ...keys] : folded })
        }
        // Menu IDs encode persisted option values. Validate the decoded
        // value against the relevant option set before constructing
        // the group patch.
        let patch: Partial<Config>
        if (id.startsWith('sort')) patch = { sort: option(SORT, +id.slice(4), c.sort) }
        else if (id.startsWith('format')) patch = { format: option(FORMAT, +id.slice(6), c.format) }
        else if (isPriority(id) || id === 'none')
            patch = { priority: id === 'none' ? [] : toggle(c.priority, id) }
        else if (fields.some(([key]) => key === id)) patch = { [id]: !c[id as keyof Config] }
        else return
        store.dispatch({ only, patch })
    }
    return { run, menu, projectMenu, quick, opened, flag, closeDraft }
}
export { actions }
