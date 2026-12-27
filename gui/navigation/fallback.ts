import type { WindowMetrics } from '../types/types'
import { DEFAULT_SIDEBAR, RESIZE_HANDLE, SECTION_INSET } from './constants'
import { sidebarToggle } from './geometry'
import { legacyMeasure } from './sidebar-measure'

const FIRST_LAYOUT_WAIT = 0.1
const MIN_WINDOW_WIDTH = 1100
const DEFAULT_EDGE = DEFAULT_SIDEBAR + RESIZE_HANDLE
const DEFAULT_CONTENT_WIDTH = 952
const CONTENT_MARGIN = 16

// 仅供缺少 Layout.Bounds 的宿主使用。优先读取侧栏自身宽度，右侧分屏可独立拖动。
export function fallbackPosition(
    layout: LayoutService,
    metrics: WindowMetrics,
    redraw: () => void,
    changed: ScriptSignal,
) {
    const legacy = legacyMeasure(layout, redraw)
    let waiting = true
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
        const edge = metrics.sectionWidth == null ? null : metrics.sectionWidth + 2 * SECTION_INSET
        if (edge == null && waiting && typeof layout.ResizeSide === 'function') return null
        // 已开始的旧版探测需要先完成恢复，否则审查区可能停留在探测宽度。
        const direct = edge != null && !legacy.isProbing()
        if (direct) {
            // 折叠只移动侧栏，不改变内容宽度。切换会话、窗口尺寸或面板时不能比较前后宽度。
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
        const sidebar = direct
            ? collapsed
                ? 0
                : edge - RESIZE_HANDLE
            : legacy.measureSidebar(hostWidth, rawSide, session, open)
        if (!direct && sidebar != null && sidebar > 0 && metrics.sidebarWidth !== sidebar) {
            metrics.sidebarWidth = sidebar
            task.delay(0, () => changed.Fire())
        }
        if ((!direct && legacy.isProbing() && !(open && sidebar != null)) || hostWidth < MIN_WINDOW_WIDTH)
            return null
        const width = hostWidth - (open ? rawSide : 0)
        if (sidebar == null) {
            // 无测量值时只允许在默认聊天区的空白边缘显示，避免遮挡正文。
            const gutter = (width - DEFAULT_EDGE - DEFAULT_CONTENT_WIDTH - CONTENT_MARGIN) / 2
            const left = Math.max(0, DEFAULT_EDGE + gap)
            return Number.isFinite(gutter) && left + railWidth <= DEFAULT_EDGE + gutter ? left : null
        }
        // 直接测量要保留小数坐标，避免缩放后横杆与会话边缘产生舍入差。
        const position = sidebar + RESIZE_HANDLE + gap
        const left = Math.max(0, direct ? position : Math.round(position))
        return left + railWidth <= width ? left : null
    }
}
