import type { SessionRow, Timing } from '../types/types'
import type { Status } from '../constants/groups'

// Map the host's busy field to the running preference here so
// counters, icons and priority rules use the same vocabulary.
const fields = {
    running: 'busy',
    unread: 'unread',
    pending: 'pending',
    error: 'error',
    input: 'input',
} as const satisfies Record<Status, keyof SessionRow>
export function hasStatus(row: Partial<SessionRow>, status: Status) {
    // A session can stay busy while awaiting user input. A pause of
    // zero milliseconds is still a pause.
    if (status === 'running' && row.pausedMs != null) return false
    return !!row[fields[status]]
}
export function waiting(status?: SessionStatus) {
    return status === 'waiting-permission' || status === 'waiting-question'
}

// Merge partial notifications without restarting a streaming
// response. The first observed busy state may lack a start until
// the API supplies it.
function transition(previous: Timing | undefined, event: Timing, now: number) {
    const next = { ...previous, ...event }
    if (event.busy) {
        next.started = event.started ?? (previous?.busy ? previous.started : previous ? now : undefined)
        next.duration = undefined
    } else if (previous?.busy && event.busy === false) {
        next.duration =
            event.duration ?? (previous.started == null ? undefined : Math.max(0, now - previous.started))
        next.unread = event.unread ?? true
    }
    // Opening a session acknowledges completion even if the idle
    // notification and route change arrive together.
    if (event.active) next.unread = false
    return next
}
export { transition }
