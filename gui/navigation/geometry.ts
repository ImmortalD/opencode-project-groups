import type { Host, Bounds, Rect } from '../types/types'
// Layout rectangles supplied by the Desktop host through `Layout.Bounds` in window overlay
// logical points. Hosts without `Layout.Bounds` use the plugin's layout fallbacks instead
// of spawning any process or running scripts.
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

function rectOf(value?: Rect | null) {
    if (!value || typeof value !== 'object') return null
    const { x, y, width, height } = value
    if (![x, y, width, height].every(Number.isFinite) || width < 0 || height < 0) return null
    return { x, y, width, height }
}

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
    function invalidate() {
        cached = null
        if (pending) return
        pending = true
        task.delay(0, () => {
            pending = false
            redraw()
        })
    }
    try {
        signal.Connect(invalidate)
    } catch {
        return null
    }
    return {
        snapshot() {
            if (cached) return cached
            const bounds: Bounds = {}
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
}

const defaultDistance = 6
function railBounds(
    snapshot: Bounds | null | undefined,
    width: number,
    height: number,
    preferredWidth = 72,
    distance = defaultDistance,
) {
    if (!snapshot || typeof snapshot !== 'object') return null
    if (!Number.isFinite(width) || !(width > 0) || !Number.isFinite(height) || !(height > 0)) return null
    if (!Number.isFinite(preferredWidth) || !(preferredWidth > 0)) return null
    const sidebar = rectOf(snapshot.sidebar)
    const sessionHeader = rectOf(snapshot.sessionHeader)
    const timelineViewport = rectOf(snapshot.timelineViewport)
    const timelineContent = rectOf(snapshot.timelineContent)
    const composer = rectOf(snapshot.composer)
    const composerDock = rectOf(snapshot.composerDock)
    if (!sidebar || !sessionHeader || !timelineViewport || !timelineContent || !composer || !composerDock)
        return null
    const gap = Number.isFinite(distance) ? Math.max(-500, Math.min(999, Math.round(distance))) : defaultDistance
    const left = Math.max(0, Math.round(sidebar.x + sidebar.width + gap))
    const top = Math.ceil(sessionHeader.y + sessionHeader.height + 8)
    const bottom = Math.ceil(height - composerDock.y + 10)
    const contentEdge = timelineContent.x > timelineViewport.x ? timelineContent.x : composer.x
    const room = Math.floor(contentEdge - left - 4)
    if (room < 8) return null
    const available = Math.min(preferredWidth, room)
    if (left < 0 || top < 0 || bottom < 0 || left + available > width) return null
    if (!(height - top - bottom > 0)) return null
    return { left, top, bottom, width: available }
}

function chatWidthFor(avail: number, chatWidth: number, resized: boolean) {
    if (!(avail > 0)) return 0
    // Desktop 旧布局：调整过宽度的聊天区最小 400 px，默认 450 px。
    // 审查区最小 320 px，未拖动时优先为它留出 480 px。
    const floor = resized ? 400 : 450
    const minTotal = floor + 320
    const maxW = avail < minTotal ? avail * (floor / minTotal) : Math.max(floor, avail - (resized ? 320 : 480))
    const minW = Math.min(400, maxW)
    return Math.min(Math.max(chatWidth, minW), maxW)
}

function sideWidthFor(windowWidth: number, sidebar: number, chatWidth: number, resized: boolean) {
    const avail = Math.max(0, windowWidth - sidebar - 24)
    return avail - chatWidthFor(avail, chatWidth, resized)
}

const validSidebar = (s: number) => s === 0 || (s >= 136 && s <= 640)
const round2 = (x: number) => Math.round(x * 100) / 100

function inferSidebarWidth(
    windowWidth: number,
    sideWidth: number,
    previous: number | null = null,
    settled = true,
    chatWidth = 600,
    resized = false,
) {
    if (!(Number.isFinite(windowWidth) && windowWidth > 0) || !(Number.isFinite(sideWidth) && sideWidth > 0))
        return null
    const sideAt = (s: number) => sideWidthFor(windowWidth, s, chatWidth, resized)
    // 旧宿主拖动中按 32 px 分档；松手后以 0.1 px 采样，容差略大于半步。
    const EPS = 0.06
    const prevExact =
        previous != null &&
        Number.isFinite(previous) &&
        validSidebar(previous) &&
        Math.abs(sideAt(previous) - sideWidth) <= EPS
    let exact = null
    for (let s = 0; s <= 640; s += 0.1) {
        if (!validSidebar(s)) continue
        if (Math.abs(sideAt(s) - sideWidth) <= EPS) {
            exact = s
            break
        }
    }
    const bucket = Math.floor(sideWidth / 32) * 32
    if (bucket >= 32 && Math.abs(bucket - sideWidth) <= EPS) {
        let lo = null,
            hi = null
        for (let s = 0; s <= 640; s += 0.1) {
            if (!validSidebar(s)) continue
            const v = sideAt(s)
            const q = v > 0 ? Math.max(1, Math.floor(Math.floor(v) / 32) * 32) : 0
            if (q === bucket) {
                if (lo == null) lo = s
                hi = s
            }
        }
        if (lo != null && hi != null) {
            if (settled && exact != null) return round2(exact)
            if (previous != null && Number.isFinite(previous)) return round2(Math.max(lo, Math.min(hi, previous)))
            if (settled) return null
            return exact != null ? round2(exact) : round2(Math.max(lo, Math.min(hi, 240)))
        }
    }
    if (exact != null) return prevExact ? previous : round2(exact)
    return null
}

function chooseSidebarModel(windowWidth: number, sideWidth: number, previous: number | null = null) {
    if (!(Number.isFinite(windowWidth) && windowWidth > 0) || !(Number.isFinite(sideWidth) && sideWidth > 0))
        return null
    const options = []
    for (const m of [
        { chatWidth: 600, resized: false },
        { chatWidth: 400, resized: true },
    ]) {
        let exact = null
        for (let s = 0; s <= 640; s += 0.1) {
            if (!validSidebar(s)) continue
            if (Math.abs(sideWidthFor(windowWidth, s, m.chatWidth, m.resized) - sideWidth) <= 0.06) {
                exact = s
                break
            }
        }
        if (exact != null) options.push({ chatWidth: m.chatWidth, resized: m.resized, width: round2(exact) })
    }
    if (!options.length) return null
    if (options.length === 1) return options[0]
    if (previous != null && Number.isFinite(previous) && previous >= 0) {
        return options.reduce((a, b) => (Math.abs(a.width - previous) <= Math.abs(b.width - previous) ? a : b))
    }
    return options.find((o) => o.chatWidth === 600) ?? options[0]
}

function sidebarWidth(snapshot?: Bounds | null) {
    const sidebar = rectOf(snapshot?.sidebar)
    return sidebar && sidebar.width > 0 ? sidebar.width : null
}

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
    inferSidebarWidth,
    chooseSidebarModel,
}
