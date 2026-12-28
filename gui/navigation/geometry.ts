import type { Host, Bounds, Rect } from '../types/types'
import { LIMITS } from '../constants/options'
import {
    DEFAULT_CHAT,
    DEFAULT_CHAT_FLOOR,
    DEFAULT_REVIEW,
    DEFAULT_SIDEBAR,
    MAX_SIDEBAR,
    MIN_CHAT,
    MIN_REVIEW,
    MIN_SIDEBAR,
    RAIL_WIDTH,
    RESIZE_BUCKET,
    SAMPLE_STEP,
    SPLIT_INSETS,
    WIDTH_EPSILON,
} from './constants'

// Layout.Bounds uses logical coordinates relative to the window
// overlay. Read the regions together so both the sidebar and the
// rail see the same layout pass.
const REGIONS = [
    'sidebar',
    'sidebarContent',
    'sidebarSections',
    'sessionHeader',
    'timelineViewport',
    'timelineFrame',
    'timelineContent',
    'composer',
    'composerDock',
]

// Copy the numeric rectangle rather than holding a host-owned
// object. Later layout changes must not alter the snapshot used
// for comparison.
function rectOf(value?: Rect | null) {
    if (!value || typeof value !== 'object') return null
    const { x, y, width, height } = value
    if (![x, y, width, height].every(Number.isFinite) || width < 0 || height < 0) return null
    return { x, y, width, height }
}

// A cached rectangle is safe only with a working change
// subscription. A host exposing just one half of the API must use
// the fallback layout.
function observeLayout(host: Host, redraw: () => void) {
    let layout: LayoutService & { Bounds?: (region: string) => Rect | null; BoundsChanged?: Signal }
    try {
        layout = host.svc('Layout')
    } catch {
        return null
    }
    if (!layout || typeof layout.Bounds !== 'function') return null
    const signal = layout.BoundsChanged
    if (!signal || typeof signal.Connect !== 'function') return null
    let cached: Bounds | null = null,
        pending = false

    // Clear the cache immediately for synchronous readers, but defer
    // the redraw decision until the host has finished publishing the
    // current batch of changes.
    function invalidate() {
        const previous = cached
        cached = null
        if (pending) return
        pending = true
        task.delay(0, () => {
            pending = false
            const next = observer.snapshot()
            // Desktop may signal a layout pass even when all relevant
            // rectangles stayed put. Compare coordinates, including regions
            // that appeared or disappeared.
            if (previous && next && REGIONS.every((region) => {
                const a = previous[region], b = next[region]
                return a?.x === b?.x && a?.y === b?.y && a?.width === b?.width && a?.height === b?.height
            })) return
            redraw()
        })
    }
    try {
        signal.Connect(invalidate)
    } catch {
        return null
    }
    const observer = {
        snapshot() {
            if (cached) return cached
            const bounds: Bounds = {}
            // Missing individual regions are allowed during layout. An
            // exception aborts the whole sample so callers cannot accidentally
            // combine two layout passes.
            for (const region of REGIONS) {
                let value
                try {
                    value = layout.Bounds!(region)
                } catch {
                    return null
                }
                const rect = rectOf(value)
                if (rect) bounds[region] = rect
            }
            return (cached = bounds)
        },
    }
    return observer
}

const defaultDistance = LIMITS.distance.default

// Map the free gutter between sidebar and messages into overlay
// offsets. Returning null suppresses the rail until all required
// regions form a usable rectangle.
function railBounds(
    snapshot: Bounds | null | undefined,
    width: number,
    height: number,
    preferredWidth: number = RAIL_WIDTH,
    distance: number = defaultDistance,
) {
    if (!snapshot || typeof snapshot !== 'object') return null
    if (!Number.isFinite(width) || !(width > 0) || !Number.isFinite(height) || !(height > 0)) return null
    if (!Number.isFinite(preferredWidth) || !(preferredWidth > 0)) return null
    // Read every edge from this snapshot. While switching sessions the
    // header and composer can disappear independently; borrowing an old
    // edge would place a stale rail over the new session.
    const sidebar = rectOf(snapshot.sidebar)
    const sessionHeader = rectOf(snapshot.sessionHeader)
    const timelineViewport = rectOf(snapshot.timelineViewport)
    const timelineContent = rectOf(snapshot.timelineContent)
    const composer = rectOf(snapshot.composer)
    const composerDock = rectOf(snapshot.composerDock)
    if (!sidebar || !sessionHeader || !timelineViewport || !timelineContent || !composer || !composerDock)
        return null
    // Measure horizontal distance from the visible right edge of the
    // sidebar. The vertical offsets instead follow the header and
    // composer dock so the rail never consumes their space.
    const { min, max } = LIMITS.distance
    const gap = Number.isFinite(distance) ? Math.max(min, Math.min(max, Math.round(distance))) : defaultDistance
    const left = Math.max(0, Math.round(sidebar.x + sidebar.width + gap))
    const top = Math.ceil(sessionHeader.y + sessionHeader.height + 8)
    const bottom = Math.ceil(height - composerDock.y + 10)
    // When timeline content fills its viewport, the composer gives a
    // second estimate of the text edge. Shrink the rail to the
    // remaining gutter before giving up.
    const contentEdge = timelineContent.x > timelineViewport.x ? timelineContent.x : composer.x
    const room = Math.floor(contentEdge - left - 4)
    if (room < 8) return null
    const available = Math.min(preferredWidth, room)
    if (left < 0 || top < 0 || bottom < 0 || left + available > width) return null
    if (!(height - top - bottom > 0)) return null
    return { left, top, bottom, width: available }
}

// Reproduce the host's forward split calculation. The inverse
// search below tests candidate sidebar widths against this same model.
function chatWidthFor(avail: number, chatWidth: number, resized: boolean) {
    if (!(avail > 0)) return 0
    // Legacy Desktop keeps a resized chat at least 400 px wide and a
    // default chat at least 450 px wide. Review needs 320 px and
    // normally reserves 480 px.
    const floor = resized ? MIN_CHAT : DEFAULT_CHAT_FLOOR
    const minTotal = floor + MIN_REVIEW
    const review = resized ? MIN_REVIEW : DEFAULT_REVIEW
    // A narrow window may be unable to satisfy both minimums. Divide
    // the remaining space proportionally so the predicted review width
    // stays within the window.
    const maxW = avail < minTotal ? avail * (floor / minTotal) : Math.max(floor, avail - review)
    const minW = Math.min(MIN_CHAT, maxW)
    return Math.min(Math.max(chatWidth, minW), maxW)
}

// SideWidth measures the review region. The left sidebar can be
// inferred only after accounting for the resize handles and the
// space claimed by chat.
function sideWidthFor(windowWidth: number, sidebar: number, chatWidth: number, resized: boolean) {
    const avail = Math.max(0, windowWidth - sidebar - SPLIT_INSETS)
    return avail - chatWidthFor(avail, chatWidth, resized)
}

const validSidebar = (s: number) => s === 0 || (s >= MIN_SIDEBAR && s <= MAX_SIDEBAR)
const round2 = (x: number) => Math.round(x * 100) / 100

// Collapse moves the sidebar out of view without resizing its
// contents. Distinguish a single toggle from the smaller steps of
// divider movement.
function sidebarToggle(windowWidth: number, sidebar: number, before: number, after: number, collapsed: boolean) {
    if (!(before > 0 && after > 0 && sidebar > 0)) return false
    const expandedSide = collapsed ? after : before
    const hiddenSide = collapsed ? before : after
    const near = (a: number, b: number) => Math.abs(a - b) < 0.1
    // In a narrow window, hiding the sidebar can also widen chat.
    // Compare both expanded and hidden layouts before treating the
    // change as a toggle.
    const defaultSide = (width: number, value: number) =>
        near(value, sideWidthFor(windowWidth, width, DEFAULT_CHAT, false)) ||
        near(value, sideWidthFor(windowWidth, width, DEFAULT_CHAT_FLOOR, false))
    if (hiddenSide > expandedSide && defaultSide(sidebar, expandedSide) && defaultSide(0, hiddenSide)) return true
    return after % RESIZE_BUCKET !== 0 && near(hiddenSide - expandedSide, sidebar)
}

// Multiple sidebar widths can yield the same split. Scan in
// ascending order for a deterministic first match, including zero
// for a collapsed sidebar.
function matchSidebar(sideAt: (width: number) => number, target: number) {
    for (let width = 0; width <= MAX_SIDEBAR; width += SAMPLE_STEP)
        if (validSidebar(width) && Math.abs(sideAt(width) - target) <= WIDTH_EPSILON) return width
    return null
}

// Invert a review width into a possible sidebar width. During a
// drag the reported width can describe an interval, so keep the
// previous estimate when it still fits.
function inferSidebarWidth(
    windowWidth: number,
    sideWidth: number,
    previous: number | null = null,
    settled = true,
    chatWidth: number = DEFAULT_CHAT,
    resized = false,
) {
    if (!(Number.isFinite(windowWidth) && windowWidth > 0) || !(Number.isFinite(sideWidth) && sideWidth > 0))
        return null
    const sideAt = (s: number) => sideWidthFor(windowWidth, s, chatWidth, resized)
    // A previous exact solution avoids jumps between equivalent widths
    // on a flat part of the split calculation.
    const prevExact =
        previous != null &&
        Number.isFinite(previous) &&
        validSidebar(previous) &&
        Math.abs(sideAt(previous) - sideWidth) <= WIDTH_EPSILON
    const exact = matchSidebar(sideAt, sideWidth)
    const bucket = Math.floor(sideWidth / RESIZE_BUCKET) * RESIZE_BUCKET
    // A multiple of the bucket size might be either a rounded drag
    // sample or a genuine final measurement. Find the whole compatible
    // range before choosing a position.
    if (bucket >= RESIZE_BUCKET && Math.abs(bucket - sideWidth) <= WIDTH_EPSILON) {
        let lo = null,
            hi = null
        for (let s = 0; s <= MAX_SIDEBAR; s += SAMPLE_STEP) {
            if (!validSidebar(s)) continue
            const v = sideAt(s)
            const q = v > 0 ? Math.max(1, Math.floor(v / RESIZE_BUCKET) * RESIZE_BUCKET) : 0
            if (q === bucket) {
                if (lo == null) lo = s
                hi = s
            }
        }
        // Prefer the exact solution after release. During movement clamp
        // the previous estimate into the compatible interval to
        // minimize visible jumps.
        if (lo != null && hi != null) {
            if (settled && exact != null) return round2(exact)
            if (previous != null && Number.isFinite(previous)) return round2(Math.max(lo, Math.min(hi, previous)))
            if (settled) return null
            return exact != null ? round2(exact) : round2(Math.max(lo, Math.min(hi, DEFAULT_SIDEBAR)))
        }
    }
    if (exact != null) return prevExact ? previous : round2(exact)
    return null
}

// Try the two known layout modes before resorting to a measurement
// probe. If both are possible, continuity with the last observed
// sidebar width breaks the tie.
function chooseSidebarModel(windowWidth: number, sideWidth: number, previous: number | null = null) {
    if (!(Number.isFinite(windowWidth) && windowWidth > 0) || !(Number.isFinite(sideWidth) && sideWidth > 0))
        return null
    const options = []
    for (const m of [
        { chatWidth: DEFAULT_CHAT, resized: false },
        { chatWidth: MIN_CHAT, resized: true },
    ]) {
        const exact = matchSidebar((s) => sideWidthFor(windowWidth, s, m.chatWidth, m.resized), sideWidth)
        if (exact != null) options.push({ chatWidth: m.chatWidth, resized: m.resized, width: round2(exact) })
    }
    if (!options.length) return null
    if (options.length === 1) return options[0]
    if (previous != null && Number.isFinite(previous) && previous >= 0) {
        return options.reduce((a, b) => (Math.abs(a.width - previous) <= Math.abs(b.width - previous) ? a : b))
    }
    return options.find((o) => o.chatWidth === DEFAULT_CHAT) ?? options[0]
}

// Width and height serve separate consumers. A valid sidebar
// rectangle can still inform header spacing before the section slot
// has been positioned.
function sidebarWidth(snapshot?: Bounds | null) {
    const sidebar = rectOf(snapshot?.sidebar)
    return sidebar && sidebar.width > 0 ? sidebar.width : null
}

// The plugin starts below native shortcuts. Use the section origin
// and the content bottom to exclude those shortcuts and leave a
// small bottom margin.
function sidebarHeight(snapshot?: Bounds | null) {
    const content = rectOf(snapshot?.sidebarContent)
    const sections = rectOf(snapshot?.sidebarSections)
    if (!content || !sections) return null
    const available = Math.floor(content.y + content.height - sections.y - 10)
    return available >= 80 ? available : null
}

export {
    defaultDistance,
    railBounds,
    sidebarWidth,
    sidebarHeight,
    observeLayout,
    sidebarToggle,
    inferSidebarWidth,
    chooseSidebarModel,
}
