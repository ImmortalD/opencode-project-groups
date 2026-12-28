import { GROUP } from '../constants/groups'
import { nextClockDelay } from '../core/time'
import type { ListRow } from '../types/types'

// All visible rows share one timer. Keep an earlier scheduled
// wake-up so frequent redraws cannot postpone a pending timestamp
// update indefinitely.
export function sidebarClock(ctx: WindowContext) {
  const clock = ctx.CreateSignal()
  let clockPending = false,
    clockTimer: TaskHandle | null = null,
    deadline = 0
  function scheduleClock(delay: number | null, now: number) {
    // A null delay means neither a visible clock nor a date cutoff
    // needs an update. Release the pending task so a static sidebar
    // can stay idle.
    if (delay == null) {
      if (!clockPending) return
      clockTimer?.cancel?.()
      clockPending = false
      clockTimer = null
      deadline = 0
      return
    }
    // Host timestamps use milliseconds while task.delay accepts
    // seconds. Compare absolute deadlines so requests made on different
    // frames remain comparable.
    const next = now + delay * 1000
    if (clockPending && deadline <= next) return
    clockTimer?.cancel?.()
    clockPending = true
    deadline = next
    clockTimer = task.delay(delay, () => {
      clockPending = false
      clockTimer = null
      deadline = 0
      clock.Fire()
    })
  }
  return { clock, scheduleClock }
}

// Inspect the viewport plus one row on either side. This margin
// absorbs small differences between estimated and measured
// virtual row heights.
export function visibleClockDelay(rows: ListRow[], offset: number, height: number, now: number) {
  let top = 0
  let best: number | null = null
  for (const row of rows) {
    if (top > offset + height + row.height) break
    top += row.height
    if (!row.clock || top + row.height < offset) continue
    // The same session may be visible in several groups with different
    // timestamp settings. Only a group displaying its duration needs
    // the one-second wake-up.
    const { session, config, group } = row.clock
    const delay = nextClockDelay(
      [session],
      [config],
      now,
      group !== GROUP.UNREAD && Number.isFinite(session.started),
    )
    if (delay != null && (best == null || delay < best)) best = delay
  }
  return best
}
