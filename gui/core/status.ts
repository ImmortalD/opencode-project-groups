import type { Timing } from '../types/types'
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
