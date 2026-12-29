import type { Host, LayoutObserver, WindowMetrics } from '../types/types'
import { SECTION_INSET, RESIZE_HANDLE } from '../navigation/constants'
import { sidebarWidth, sidebarHeight } from '../navigation/geometry'

const SCROLLBAR = 10
const LEGACY_RESERVED_HEIGHT = 178
const DEFAULT_HEIGHT = 540

// Without measured section bounds, reserve 178 logical pixels for
// the native shortcuts and outer margins above and below the list.
const estimatedHeight = (windowHeight: number) => Math.max(80, Math.round(windowHeight) - LEGACY_RESERVED_HEIGHT)

// Prefer the overlay's logical height. A parent window can report
// physical pixels, so account for display scaling before applying
// the same estimate.
function fallbackHeight(host: Host, metrics: WindowMetrics) {
  const observed = Number(metrics?.height)
  if (Number.isFinite(observed) && observed > 0) {
    return estimatedHeight(observed)
  }
  try {
    const bounds = host.svc('Windows')?.ParentBounds?.()
    const height = Number(bounds?.height),
      scale = Number(bounds?.scale)
    if (Number.isFinite(height) && height > 0) {
      const logical = height / (Number.isFinite(scale) && scale > 0 ? scale : 1)
      return estimatedHeight(logical)
    }
  } catch {}
  return DEFAULT_HEIGHT
}

export function sidebarLayout(host: Host, layout: LayoutObserver, metrics: WindowMetrics) {
  const snapshot = layout?.snapshot?.()
  const outerWidth = sidebarWidth(snapshot)
  // Convert all three width sources to section coordinates. The
  // legacy estimate excludes the resize handle, while the internal
  // probe already excludes both margins.
  const outer = outerWidth ?? (metrics.sidebarWidth == null ? undefined : metrics.sidebarWidth + RESIZE_HANDLE)
  const section =
    outerWidth == null && metrics.sectionWidth != null
      ? metrics.sectionWidth
      : (outer ?? Infinity) - 2 * SECTION_INSET
  const measuredWidth = Math.min(snapshot?.sidebarSections?.width ?? Infinity, section - SCROLLBAR)
  const measuredHeight = sidebarHeight(snapshot)
  const availableHeight = measuredHeight ?? fallbackHeight(host, metrics)
  return { measuredWidth, availableHeight }
}
