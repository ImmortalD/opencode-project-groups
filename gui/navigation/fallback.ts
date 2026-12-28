import type { WindowMetrics } from '../types/types'
import { DEFAULT_SIDEBAR, RESIZE_HANDLE, SECTION_INSET } from './constants'
import { sidebarToggle } from './geometry'
import { legacyMeasure } from './sidebar-measure'

// Give the sidebar section a chance to report its own width before
// probing the review pane. These dimensions describe the default
// centered chat layout.
const FIRST_LAYOUT_WAIT = 0.1
const MIN_WINDOW_WIDTH = 1100
const DEFAULT_EDGE = DEFAULT_SIDEBAR + RESIZE_HANDLE
const DEFAULT_CONTENT_WIDTH = 952
const CONTENT_MARGIN = 16

// Use this path only without a working bounds observer. The
// sidebar's own width remains useful even when the right divider
// moves independently.
export function fallbackPosition(
    layout: LayoutService,
    metrics: WindowMetrics,
    redraw: () => void,
    changed: ScriptSignal,
) {
    const legacy = legacyMeasure(layout, redraw)
    let waiting = true
    // The first render can precede the section's scroll measurement.
    // Schedule another attempt for windows where that measurement
    // never arrives.
    task.delay(FIRST_LAYOUT_WAIT, () => {
        waiting = false
        if (metrics.sectionWidth == null) redraw()
    })
    let previous: { session: string; hostWidth: number; rawSide: number; edge: number; open: boolean } | undefined
    let collapsed = false
    return (
        session: string,
        hostWidth: number,
        rawSide: number,
        open: boolean,
        gap: number,
        railWidth: number,
    ) => {
        // The section reports its inner viewport. Add both margins back to
        // recover the outer edge used for positioning the navigation rail.
        const edge = metrics.sectionWidth == null ? null : metrics.sectionWidth + 2 * SECTION_INSET
        if (edge == null && waiting && typeof layout.ResizeSide === 'function') return null
        // Finish restoring any temporary probe width before switching to
        // direct measurements. Otherwise the review pane could remain at
        // the probe size.
        const direct = edge != null && !legacy.isProbing()
        if (direct) {
            // A collapsed sidebar moves offscreen while retaining its measured
            // width. Compare only readings from the same session, window size
            // and pane state.
            if (!previous || previous.edge !== edge) collapsed = false
            else if (
                previous.session === session &&
                previous.hostWidth === hostWidth &&
                previous.open === open &&
                sidebarToggle(hostWidth, edge - RESIZE_HANDLE, previous.rawSide, rawSide, collapsed)
            )
                collapsed = !collapsed
            previous = { session, hostWidth, rawSide, edge, open }
        }
        // A collapsed sidebar contributes no visible width. For an expanded
        // one, separate the resize handle so both measurement paths count
        // it exactly once.
        const sidebar = direct
            ? collapsed
                ? 0
                : edge - RESIZE_HANDLE
            : legacy.measureSidebar(hostWidth, rawSide, session, open)
        // Publish the inferred width for header layout on the next task.
        // Firing the shared signal inside the current render could trigger
        // another layout pass immediately.
        if (!direct && sidebar != null && sidebar > 0 && metrics.sidebarWidth !== sidebar) {
            metrics.sidebarWidth = sidebar
            task.delay(0, () => changed.Fire())
        }
        if ((!direct && legacy.isProbing() && !(open && sidebar != null)) || hostWidth < MIN_WINDOW_WIDTH)
            return null
        const width = hostWidth - (open ? rawSide : 0)
        if (sidebar == null) {
            // With no measurement, draw only if the entire rail fits inside the
            // estimated empty gutter. Hiding it is preferable to covering message text.
            const gutter = (width - DEFAULT_EDGE - DEFAULT_CONTENT_WIDTH - CONTENT_MARGIN) / 2
            const left = Math.max(0, DEFAULT_EDGE + gap)
            return Number.isFinite(gutter) && left + railWidth <= DEFAULT_EDGE + gutter ? left : null
        }
        // Keep fractional coordinates from direct measurements. Rounding
        // these twice can change the apparent gap at non-integral display scales.
        const position = sidebar + RESIZE_HANDLE + gap
        const left = Math.max(0, direct ? position : Math.round(position))
        return left + railWidth <= width ? left : null
    }
}
