import type { Snapshot, SessionRow } from '../types/types'

// Compare only sidebar inputs. Streaming tokens and cost changes
// also advance the host version but do not necessarily change
// any visible row.
function sameSession(a: SessionRow, b: SessionRow) {
  return (
    a.id === b.id &&
    a.serverId === b.serverId &&
    a.title === b.title &&
    a.projectId === b.projectId &&
    a.directory === b.directory &&
    a.parentId === b.parentId &&
    a.busy === b.busy &&
    a.status === b.status &&
    a.created === b.created &&
    a.updated === b.updated &&
    a.archived === b.archived &&
    a.idle === b.idle &&
    a.outcome === b.outcome &&
    a.started === b.started &&
    a.duration === b.duration &&
    a.unread === b.unread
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
      return (
        p.id === next.id &&
        p.directory === next.directory &&
        p.name === next.name &&
        (p.sandboxes?.length ?? 0) === (next.sandboxes?.length ?? 0) &&
        (p.sandboxes ?? []).every((path, j) => path === next.sandboxes?.[j])
      )
    }) && a.sessions.every((s, i) => sameSession(s, b.sessions[i]))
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

export { sameResponse, sameSession, matchesDisplay, type Display }
