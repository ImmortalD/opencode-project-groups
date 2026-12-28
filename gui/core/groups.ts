import { sessionKey, projectKey } from './keys'
import { tr } from '../i18n/index'
import { hasStatus } from './status'
import type { Groups, ProjectRow, Snapshot, Preferences, Row } from '../types/types'

// Resolve labels on access so an open window follows language
// changes without recreating the group definitions.
const labels = {
    get running() {
        return tr('group.running')
    },
    get unread() {
        return tr('group.unread')
    },
    get projects() {
        return tr('group.projects')
    },
    get recent() {
        return tr('group.recent')
    },
    get chats() {
        return tr('group.chats')
    },
}

// Desktop assigns internal IDs to standalone chats. Match the full
// scratch UUID shape so a real project with a similar prefix
// remains visible.
function hasProject(id: unknown): id is string {
    return (
        typeof id === 'string' &&
        !!id &&
        id !== 'global' &&
        !/^scratch-[0-9a-f]{8}-(?:[0-9a-f]{4}-){3}[0-9a-f]{12}$/i.test(id)
    )
}

// Build a single row per session and share it across the relevant
// lists. Consumers must sort their own arrays without attaching
// group-specific data to shared rows.
function groups({ server: current, projects, sessions }: Snapshot) {
    const server = current ?? ''
    const result: Groups = { running: [], unread: [], projects: [], recent: [], chats: [] }
    const index = new Map<string, ProjectRow>()
    function project(id: string, name?: string | null, directory?: string | null) {
        if (!index.has(id)) {
            const p = {
                id,
                name: name || directory?.split(/[\\/]/).pop() || id,
                directory,
                key: projectKey(server, id),
                serverId: server,
                children: [],
            }
            index.set(id, p)
            result.projects.push(p)
        }
        return index.get(id)!
    }
    // Seed the index before walking sessions to retain empty projects.
    // A session can also introduce a project before its metadata arrives.
    for (const p of projects) {
        if (!hasProject(p.id)) continue
        const entry = project(p.id, p.name, p.directory)
        if (Array.isArray(p.sandboxes)) entry.sandboxes = p.sandboxes
    }
    for (const item of sessions) {
        if (item.parentId || item.hidden || item.archived || (item.serverId && item.serverId !== server)) continue
        const row: Row = { ...item, key: sessionKey(server, item.id), serverId: server }
        if (hasProject(row.projectId)) {
            const p = project(row.projectId, null, row.directory)
            if (!p.directory && row.directory) p.directory = row.directory
            row.projectName = p.name
            p.children.push(row)
            result.recent.push(row)
        } else result.chats.push(row)
        if (hasStatus(row, 'running')) result.running.push(row)
        // Pending requests and failures need attention even when read. The
        // numeric unread count still uses the unread flag alone.
        if (row.unread || row.pending || row.error) result.unread.push(row)
    }
    return result
}

// Accept absolute local, UNC and POSIX roots. Reject traversal
// segments rather than guessing how the target server resolves them.
function directoryPath(value: unknown) {
    if (typeof value !== 'string') return ''
    const raw = value.trim().replace(/^"(.*)"$/, '$1')
    if (!raw || /[\x00-\x1f]/.test(raw)) return ''
    const win = /^(?:[a-z]:[\\/]|[\\/]{2})/i.test(raw)
    if (!win && !raw.startsWith('/')) return ''
    const path = win ? raw.replace(/\//g, '\\') : raw
    const root = win ? path.match(/^(?:[a-z]:\\|\\\\[^\\]+\\[^\\]+(?:\\|$))/i)?.[0] : '/'
    if (!root || (win && /[<>:"|?*]/.test(path.slice(2)))) return ''
    const sep = win ? '\\' : '/',
        parts = path.slice(root.length).split(sep).filter(Boolean)
    if (parts.some((x) => x === '.' || x === '..')) return ''
    return root + parts.join(sep)
}

// A trailing separator makes prefix checks respect directory
// boundaries. Fold case only for Windows paths and preserve the
// original spelling for display.
export function directoryKey(value: unknown) {
    const path = directoryPath(value)
    if (!path) return ''
    return path.startsWith('/') ? path.replace(/\/?$/, '/') : path.toLowerCase().replace(/\\?$/, '\\')
}
function directoryFilter(values: string[] = []) {
    const roots = values.map(directoryKey).filter(Boolean)
    if (!roots.length) return () => false
    return (value: unknown) => {
        const path = directoryKey(value)
        return roots.some((root) => path.startsWith(root))
    }
}

// Apply project and directory rules before grouping or searching.
// Hiding a project root also hides sessions in its worktrees
// outside that root.
function decorate(snap: Snapshot, p: Preferences) {
    const closed = new Set(p.closedProjects)
    const hidden = directoryFilter(p.hiddenDirectories)
    for (const x of snap.projects) {
        if (hasProject(x.id) && hidden(x.directory)) closed.add(projectKey(snap.server, x.id))
    }
    const visible = (id?: string | null) => !closed.has(projectKey(snap.server, id))
    return {
        ...snap,
        projects: snap.projects.filter((x) => visible(x.id)),
        sessions: snap.sessions
            .filter((x) => visible(x.projectId) && !hidden(x.directory))
            .map((x) => {
                const key = sessionKey(snap.server, x.id),
                    flag = p.flags[key] || {}
                return {
                    ...x,
                    key,
                    title: (x.draftTab && flag.draftTitle) || x.title,
                    pin: flag.pin,
                    // Manual read and hide choices apply until a newer completion
                    // arrives. Missing timestamps cannot prove that a new reply has arrived.
                    hidden: flag.closed || (flag.hidden && !((x.idle ?? NaN) > (flag.idle ?? NaN))),
                    unread:
                        flag.unread != null && !((x.idle ?? NaN) > (flag.idle ?? NaN))
                            ? flag.unread
                            : x.unread && x.id !== snap.active,
                }
            }),
    }
}
export { labels, groups, decorate, hasProject, directoryPath, directoryFilter }
