import { tr } from '../i18n/index'
import type { SessionRow } from '../types/types'

export const PAGE_SIZE = 100
export const sessionPath = (api: ServerService, id: string) => '/api/session/' + api.EncodeUri(id)

// Cursor identity guards against loops without truncating overlapping pages.
export function cursorTracker() {
  const seen = new Set<string>()
  return (next: unknown, length: number) => {
    if (!length || typeof next !== 'string' || !next || seen.has(next)) return ''
    seen.add(next)
    return next
  }
}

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

export async function readSessions(api: ServerService, server: string, stale: () => boolean) {
  async function read<T>(path: string, server: string) {
    const res = await api.RequestAsync<T>('GET', path, undefined, { server })
    if (!res.ok) throw Error(res.error || tr('error.load'))
    if (!res.json) throw Error(tr('error.load'))
    return res.json
  }

  const list = await read<ProjectInfo[]>('/api/project', server)
  if (stale()) return
  if (!Array.isArray(list)) throw Error(tr('error.load'))
  const projects = list
    .filter((p) => typeof p?.id === 'string')
    .map((p) => ({ ...p, directory: p.canonical, serverId: server }))
  // Sessions can move between pages while the list is being fetched.
  // Index by ID to absorb overlapping results without inflating group counts.
  const rows = new Map<string, SessionRow>()
  const advance = cursorTracker()
  let cursor = ''
  do {
    const page = await read<Page>(
      `/api/session?archived=false&limit=${PAGE_SIZE}` + (cursor ? '&cursor=' + api.EncodeUri(cursor) : ''),
      server,
    )
    if (stale()) return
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
        duration: t.idle != null && t.busy != null && t.idle >= t.busy ? t.idle - t.busy : undefined,
      })
    }
    // Even a completely overlapping page may advance the cursor.
    // Bound loops by cursor identity, independently of row IDs.
    cursor = advance(page.cursor?.next, page.data.length)
  } while (cursor)
  return { projects, rows }
}
