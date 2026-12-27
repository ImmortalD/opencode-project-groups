import { ROW_GAP } from '../constants/metrics'
import { tr } from '../i18n/index'
import type { Store, ListRow, ScrollState } from '../types/types'
import ui from '@opencode/ui'
// 容器宽度要超过侧栏上限，确保 maxX 始终能反映可视宽度。
const PROBE_WIDTH = 1024
const clamp = (x: number, lo: number, hi: number) => Math.max(lo, Math.min(x, hi))

// 宿主管理滚轮和虚拟行；滑块拖动通过 scrollToIndex 定位到同一列表。
function viewport(store: Store, redraw: () => void, scroll: ScrollState, onWidth?: (width: number) => void) {
  let resizing: { start: number; height: number } | null = null,
    drag: { top: number; offset: number } | null = null
  let offset = 0,
    request: number | undefined,
    signature: string,
    measured: number | null = null
  return function draw(
    rows: ListRow[],
    toolbar: UiNode | null,
    toolbarHeight: number,
    available: number,
    version: string,
    filter: string,
    focusRow: number | undefined,
    handlers: UiFrameProps | null,
  ) {
    const { sidebarHeight: saved, hideNativeSessions } = store.get()
    // 分栏时给原生列表留 72 px；小窗口的插件最小高度为 80 px。
    const max = Math.max(80, available - 72)
    const limit = (h: number) => clamp(Math.round(h), Math.min(160, max), max)
    // The native list gets the remaining height below sidebar.section.
    // Keep the split height separate so toggling back restores it.
    const split = limit(saved != null && Number.isFinite(saved) ? saved : available * 0.75)
    const total = resizing?.height ?? (hideNativeSessions ? available : split)
    const height = total - (toolbar ? toolbarHeight : 0) - 12
    const grip = (
      <row
        key="sidebar-resize"
        h={12}
        w="full"
        center={true}
        cursor="row-resize"
        help={hideNativeSessions ? tr('sidebar.restore') : tr('sidebar.resize')}
        hover="surface-hover"
        radius={5}
        onDrag={(e) => {
          if (e.phase === 'down') {
            resizing = { start: total, height: total }
            return
          }
          if (!resizing || e.dy == null) return
          const next = hideNativeSessions && e.dy >= -4 ? available : limit(resizing.start + e.dy)
          if (e.phase === 'up') {
            resizing = null
            if (!e.cancelled && next !== available) store.set({ sidebarHeight: next, hideNativeSessions: false })
          } else resizing.height = next
          redraw()
        }}
      >
        <box w={38} h={3} radius={2} fill="border-strong" />
      </row>
    )
    let size = 0
    for (const row of rows) size += row.height
    // 普通滚动和计时更新不需要累计高度数组，仅拖动定位时查找目标行。
    function rowAt(position: number) {
      let end = 0
      for (let i = 0; i < rows.length; i++) {
        end += rows[i].height
        if (end > position) return i
      }
      return rows.length - 1
    }
    const id = JSON.stringify([filter, rows.length, size, height])
    if (signature !== id) {
      signature = id
      measured = null
      request = undefined
      offset = clamp(offset, 0, Math.max(0, size - height))
    }
    const range = measured ?? Math.max(0, size - height)
    scroll.offset = offset
    scroll.height = height
    scroll.step = (direction) => {
      if (direction < 0 ? offset <= 0 : offset >= range) return false
      const edge = direction < 0 ? offset - 32 : offset + height + 32
      request = rowAt(edge)
      redraw()
      return true
    }
    const length = Math.min(height, Math.max(24, Math.round((height * height) / (height + range))))
    const travel = height - length
    const top = range ? Math.round(travel * clamp(offset / range, 0, 1)) : 0
    const thumb =
      range > 0 ? (
        <row
          key="sidebar-thumb"
          w={9}
          h={length}
          center={true}
          cursor="grab"
          radius={5}
          pin={{ right: 0, top }}
          hover="surface-hover"
          onDrag={(e) => {
            if (e.phase === 'down') {
              drag = { top, offset }
              redraw()
              return
            }
            if (!drag || e.dy == null) return
            const fraction = clamp((drag.top + e.dy) / travel, 0, 1)
            offset = e.cancelled ? drag.offset : fraction * range
            const target = offset + (offset > drag.offset ? height - 1 : 0)
            request = rowAt(target)
            if (e.phase === 'up') drag = null
            redraw()
          }}
        >
          <box w={5} h={length} radius={3} fill="text-weaker" />
        </row>
      ) : null
    const list = ui.virtualList({
      key: 'sidebar-scroll',
      w: 'full',
      h: height,
      minH: 0,
      ...{ clip: true },
      scrollY: true,
      gap: ROW_GAP,
      count: rows.length,
      estimatedRowHeight: Math.round(size / (rows.length || 1)) || 36,
      version,
      rowKey: (i) => rows[i].key,
      renderRow: (i) => rows[i].render(),
      scrollToIndex: focusRow ?? request,
      onScroll: (e) => {
        if (
          e.maxY == null ||
          e.y == null ||
          drag ||
          signature !== id ||
          !Number.isFinite(e.maxY) ||
          !Number.isFinite(e.y)
        )
          return
        if (measured === e.maxY && offset === e.y) return
        measured = e.maxY
        offset = e.y
        request = undefined
        scroll.offset = offset
        scroll.moved?.()
        redraw()
      },
    })
    const container = handlers ? ui.frame : ui.col
    return container(
      { w: 'full', h: total, shrink: false, ...(handlers ? { direction: 'col', ...handlers } : {}) },
      [
        // 初次布局和宽度变化时，Desktop 会报告最大横向滚动距离。
        // 固定的零高度行不占布局空间，内容宽度减去 maxX 即为当前可视宽度。
        onWidth ? (
          <row
            key="sidebar-width"
            pin={{ left: 0, right: 0, top: 0 }}
            h={0}
            scrollX={true}
            onScroll={({ maxX }) => {
              if (maxX != null && maxX > 0 && maxX < PROBE_WIDTH) onWidth(PROBE_WIDTH - maxX)
            }}
          >
            <box w={PROBE_WIDTH} h={1} />
          </row>
        ) : null,
        toolbar,
        <frame key="sidebar-content" h={height} w="full" pr={range > 0 ? 10 : 0}>
          {list}
          {thumb}
        </frame>,
        grip,
      ],
    )
  }
}
export { viewport }
