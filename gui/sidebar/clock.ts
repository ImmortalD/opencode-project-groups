import { GROUP } from '../constants/groups'
import { nextClockDelay } from '../core/time'
import type { ListRow } from '../types/types'

// 所有可见行共用一个定时器。若已有更早的唤醒时间，保留它，避免重绘不断推迟刷新。
export function sidebarClock(ctx: WindowContext) {
  const clock = ctx.CreateSignal()
  let clockPending = false,
    clockTimer: TaskHandle | null = null,
    clockDelay = 0
  function scheduleClock(delay: number | null) {
    if (delay == null) {
      if (!clockPending) return
      clockTimer?.cancel?.()
      clockPending = false
      clockTimer = null
      clockDelay = 0
      return
    }
    if (clockPending && clockDelay <= delay) return
    clockTimer?.cancel?.()
    clockPending = true
    clockDelay = delay
    clockTimer = task.delay(delay, () => {
      clockPending = false
      clockTimer = null
      clockDelay = 0
      clock.Fire()
    })
  }
  return { clock, scheduleClock }
}

// 只计算视口附近的会话；上下各预留一行，容纳虚拟列表估高与实际行高的偏差。
export function visibleClockDelay(rows: ListRow[], offset: number, height: number, now: number) {
  let top = 0
  let best: number | null = null
  for (const row of rows) {
    if (top > offset + height + row.height) break
    top += row.height
    if (!row.clock || top + row.height < offset) continue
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
