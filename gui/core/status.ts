import type { SessionRow, Timing } from '../types/types'
import type { Status } from '../constants/groups'

// Desktop 称运行中为 busy，配置和统计称为 running。统一在这里转换。
const fields = {
    running: 'busy',
    unread: 'unread',
    pending: 'pending',
    error: 'error',
    input: 'input',
} as const satisfies Record<Status, keyof SessionRow>
export function hasStatus(row: Partial<SessionRow>, status: Status) {
    if (status === 'running' && row.pausedMs != null) return false
    return !!row[fields[status]]
}
export function waiting(status?: SessionStatus) {
    return status === 'waiting-permission' || status === 'waiting-question'
}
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
    if (event.active) next.unread = false
    return next
}
export { transition }
