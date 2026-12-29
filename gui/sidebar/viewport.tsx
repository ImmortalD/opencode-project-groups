import { BATCH_HEIGHT, ROW_GAP, TOOLBAR_HEIGHT } from '../constants/metrics'
import { tr } from '../i18n/index'
import type { Store, ListRow, ScrollState } from '../types/types'
import ui from '@opencode/ui'
import { clamp } from '../core/values'

// Make the probe wider than the largest sidebar so the horizontal
// scroll range always reveals the inner viewport width.
const PROBE_WIDTH = 1024

// Desktop owns wheel scrolling and virtual row mounting. Thumb
// drags issue scrollToIndex requests against that same list so both
// inputs stay synchronized.
function viewport(store: Store, redraw: () => void, scroll: ScrollState, onWidth?: (width: number) => void) {
  let resizing: { start: number; height: number } | null = null
  const content = scrollingList('sidebar', redraw, scroll)
  return function draw(
    rows: ListRow[],
    searchBar: UiNode,
    batchBar: UiNode | null,
    available: number,
    version: string,
    filter: string,
    focusRow: number | undefined,
    handlers: UiFrameProps | null,
  ) {
    const { sidebarHeight: saved, hideNativeSessions } = store.get()
    // Reserve 72 px for the native list in split mode. In very small
    // windows keep at least 80 px available to the plugin.
    const max = Math.max(80, available - 72)
    const limit = (h: number) => clamp(Math.round(h), Math.min(160, max), max)
    // The native list gets the remaining height below sidebar.section.
    // Keep the split height separate so toggling back restores it.
    const split = limit(saved != null && Number.isFinite(saved) ? saved : available * 0.75)
    const total = resizing?.height ?? (hideNativeSessions ? available : split)
    // The search field, optional batch count and resize grip sit
    // outside the scrolling region. Only the remainder contributes to
    // the thumb and visible clock range.
    const height = Math.max(0, total - TOOLBAR_HEIGHT - (batchBar ? BATCH_HEIGHT : 0) - 12)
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
          // Ignore small movements when the native list is hidden. Preview a
          // split while dragging and commit the height only on a successful release.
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
    const body = content(rows, height, version, filter, focusRow)
    const container = handlers ? ui.frame : ui.col
    return container(
      { w: 'full', h: total, shrink: false, ...(handlers ? { direction: 'col', ...handlers } : {}) },
      [
        // The hidden probe reports the section's inner width on resize.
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
        searchBar,
        batchBar,
        body,
        grip,
      ],
    )
  }
}

// Each surface owns its scroll offset and drag state. The question
// panel shares the sidebar's thumb mechanics without its split layout.
export function scrollingList(name: string, redraw: () => void, scroll?: ScrollState) {
  let drag: { top: number; offset: number } | null = null
  let offset = 0,
    request: number | undefined,
    signature: string,
    measured: number | null = null
  return (rows: ListRow[], height: number, version: string, filter: string, focusRow?: number) => {
    let size = 0
    for (const row of rows) size += row.height
    // Ordinary scrolling and clock ticks need no cumulative height
    // table. Resolve a pixel offset to a row only for an explicit
    // scroll request.
    function rowAt(position: number) {
      let end = 0
      for (let i = 0; i < rows.length; i++) {
        end += rows[i].height
        if (end > position) return i
      }
      return rows.length - 1
    }
    // A changed query or geometry invalidates the host's last scroll
    // range. Clamp the previous offset until Desktop reports the new
    // measured extent.
    const id = JSON.stringify([filter, rows.length, size, height])
    if (signature !== id) {
      signature = id
      measured = null
      request = undefined
      offset = clamp(offset, 0, Math.max(0, size - height))
    }
    const range = measured ?? Math.max(0, size - height)
    if (scroll) {
      scroll.offset = offset
      scroll.height = height
    }
    // Edge scrolling requests a row just beyond the current viewport.
    // Stop the drag controller's repeat loop when there is no more
    // content in that direction.
    if (scroll)
      scroll.step = (direction) => {
        if (direction < 0 ? offset <= 0 : offset >= range) return false
        const edge = direction < 0 ? offset - 32 : offset + height + 32
        request = rowAt(edge)
        redraw()
        return true
      }
    // Size the thumb by the visible fraction of the content. Enforce a
    // minimum hit area and map the full scroll range to the
    // remaining track length.
    const length = Math.min(height, Math.max(24, Math.round((height * height) / (height + range))))
    const travel = height - length
    const top = range ? Math.round(travel * clamp(offset / range, 0, 1)) : 0
    const thumb =
      travel > 0 && range > 0 ? (
        <row
          key={name + '-thumb'}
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
            // Use the initial thumb position throughout the gesture. Mapping
            // each delta from the previous frame would compound movement and
            // prevent accurate cancellation.
            const fraction = clamp((drag.top + e.dy) / travel, 0, 1)
            offset = e.cancelled ? drag.offset : fraction * range
            // Target the leading edge when moving up and the trailing edge when
            // moving down. This makes the final row reachable even with
            // unequal row heights.
            const target = offset + (offset > drag.offset ? height - 1 : 0)
            request = rowAt(target)
            if (e.phase === 'up') drag = null
            redraw()
          }}
        >
          <box w={5} h={length} radius={3} fill="text-weaker" />
        </row>
      ) : null
    // Native virtualization needs a height estimate before rows mount.
    // Stable keys preserve row identity while the version refreshes
    // content for the existing keys.
    const list = ui.virtualList({
      key: name + '-scroll',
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
        // Ignore callbacks from a previous list layout and intermediate
        // native scroll reports during a thumb drag. Either could overwrite
        // the current pointer position.
        if (
          e.maxY == null ||
          e.y == null ||
          drag ||
          signature !== id ||
          !Number.isFinite(e.maxY) ||
          !Number.isFinite(e.y)
        )
          return
        // Desktop can repeat identical measurements. Recompute drag targets
        // only when an observed offset or scroll range actually changes.
        if (measured === e.maxY && offset === e.y) return
        measured = e.maxY
        offset = e.y
        request = undefined
        if (scroll) {
          scroll.offset = offset
          scroll.moved?.()
        }
        redraw()
      },
    })
    return (
      <frame key={name + '-content'} h={height} w="full" pr={range > 0 ? 10 : 0}>
        {list}
        {thumb}
      </frame>
    )
  }
}
export { viewport }
