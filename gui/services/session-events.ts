import { sessionKey } from '../core/keys'
import { waiting } from '../core/status'
import type { Snapshot, SessionRow } from '../types/types'
import type { runTimers } from './run-timers'

// Form creation nests its request metadata. Replies and execution
// events expose their session identifier directly on the payload.
interface EventData {
  sessionID?: string
  requestID?: string
  id?: string
  form?: EventData
}

export function sessionEvents(
  api: ServerService,
  current: () => string | null,
  snapshot: () => Snapshot,
  generation: () => number,
  removed: (key: string) => boolean,
  timers: ReturnType<typeof runTimers>,
  invalidate: () => void,
) {
  // GUI 1.15+ exposes Session.status. Keep V2 events for older hosts and API-only rows.
  const requests = new Map<string, Set<string>>(),
    outcomes = new Map<string, { error: boolean; generation: number }>()
  function onEvent({ serverId, type, data }: ServerEvent<EventData>) {
    // During a server switch the selected server and loaded snapshot
    // may temporarily disagree. A request belongs here only when both
    // identify its source.
    if (serverId !== snapshot().server || serverId !== current()) return
    const item = type === 'form.created' ? data?.form : data
    const id = item?.sessionID
    if (!id || removed(sessionKey(serverId, id))) return
    // Execution boundaries end pending requests for this run. Record
    // the refresh generation so an older response cannot undo the newer
    // execution outcome.
    if (type.startsWith('session.execution.')) {
      requests.delete(id)
      outcomes.set(id, { error: type === 'session.execution.failed', generation: generation() })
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
      error:
        status != null
          ? status === 'error'
          : !pending && (outcomes.get(id)?.error ?? (!busy && row.outcome === 'failed')),
    }
    // A loading snapshot may temporarily lack a busy flag. Do not
    // finalize a restored timer until there is a reliable idle observation.
    if (!row.parentId && (!snapshot().loading || busy)) timers.apply(result, ownWait, now)
    return result
  }

  return { requests, outcomes, flags }
}
