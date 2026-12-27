import { relocation } from '../services/relocate'
import type { Host, Store, Row, ProjectRow, ScrollState, Placement } from '../types/types'
import { orderKey } from '../core/keys'
import { GROUP } from '../constants/groups'
export interface Target {
  id: string
  center: number
  project?: ProjectRow
  header?: boolean
}
interface Gesture {
  group: string
  from: string
  to: string
  start: number
  token: object
  dy: number
  after?: boolean
  edge?: number
  destination?: string
  retarget?: (() => void) | null
}
export type Move = (from: string, to: string, position: Placement) => void

// 手势跨重绘保留；每次绘制按当前分组和可见行重新计算目标。
export function dragController(host: Host, store: Store, redraw: () => void, selecting: () => boolean) {
  let gesture: Gesture | null = null
  const scroll: ScrollState = { offset: 0, height: 0, step: () => false, moved: () => gesture?.retarget?.() }

  const relocate = relocation(host, store)
  function autoScroll(token: object) {
    if (gesture?.token !== token || !gesture.edge) return
    if (scroll.step(gesture.edge)) task.delay(0.16, () => autoScroll(token))
  }

  function forView(server: string | null, searching: boolean) {
    function insertion(group: string, id: string) {
      if (
        selecting() ||
        !gesture ||
        (gesture.destination || gesture.group) !== group ||
        gesture.to !== id ||
        gesture.from === id
      )
        return null
      return (
        <box
          key={gesture.after ? 'insert-after' : 'insert-before'}
          h={2}
          radius={1}
          fill="text-interactive"
          pin={{ left: 2, right: 2, [gesture.after ? 'bottom' : 'top']: 0 }}
        />
      )
    }
    const lifted = (group: string, id: string) =>
      gesture?.group === group && gesture.from === id && Math.abs(gesture.dy) >= 4
    function preview(group: string, id: string, title: string, h: number) {
      if (!gesture || !lifted(group, id)) return null
      return (
        <row
          key="drag-preview"
          pin={{ left: 3, right: 3, top: gesture.dy }}
          h={h}
          raise={true}
          radius={7}
          px={10}
          gap={7}
          align="center"
          fill="surface-1"
          border="text-interactive"
          borderWidth={1}
          enter="fade scale spring:0.12"
        >
          <text color="text-interactive">{'⠿'}</text>
          <text weight="semibold" truncate={true} shrink={true}>
            {title}
          </text>
        </row>
      )
    }
    function draggable(group: string, rows: Target[], id: string, move: Move, session?: Row): UiBoxProps {
      if (selecting() || searching) return {}
      function onDrag(e: Pick<UiEvent, 'phase' | 'dy' | 'cancelled'>) {
        if (e.dy == null) return
        if (selecting() || host.current() !== server) {
          gesture = null
          return
        }
        if (e.phase === 'down') {
          gesture = { group, from: id, to: id, start: scroll.offset, dy: 0, token: {} }
          return
        }
        if (gesture?.from !== id || gesture.group !== group) return
        const origin = rows.find((x) => x.id === id)
        if (!origin) {
          gesture = null
          redraw()
          return
        }
        const dy = e.dy + (session ? scroll.offset - gesture.start : 0)
        const y = origin.center + dy
        const nearest = rows.reduce((a, b) => (Math.abs(b.center - y) < Math.abs(a.center - y) ? b : a), origin)
        const cross = session && nearest.project && nearest.project.id !== session.projectId
        const outside = session && (Math.abs(nearest.center - y) > 36 || (nearest.header && !cross))
        // 展开后的分组可能高于视口，此时允许直接跨到相邻标题。
        const adjacent = rows[rows.indexOf(origin) + Math.sign(e.dy)]
        const to = outside
          ? id
          : !session && nearest === origin && Math.abs(dy) >= 26 && adjacent
            ? adjacent.id
            : nearest.id
        const after = cross ? nearest.header || y > nearest.center : dy > 0
        if (e.phase === 'up') {
          gesture = null
          if (to !== id && !e.cancelled) {
            const pos = after ? 'after' : 'before'
            if (cross) task.spawn(() => relocate(session, nearest.project!, to, pos))
            else if (!nearest.header) move(id, to, pos)
          }
          redraw()
        } else if (dy !== gesture.dy) {
          const pos = y - scroll.offset
          // 距上下边缘 22 px 内触发自动滚动；忽略不超过 5 px 的抖动。
          const edge = session && Math.abs(e.dy) > 5 ? (pos < 22 ? -1 : pos > scroll.height - 22 ? 1 : 0) : 0
          const start = edge && !gesture.edge
          const delta = e.dy
          gesture = {
            ...gesture,
            to,
            dy,
            after,
            edge,
            destination: cross
              ? nearest.header
                ? GROUP.PROJECTS
                : orderKey(server, nearest.project!.key)
              : group,
            retarget: session ? () => onDrag({ phase: 'move', dy: delta }) : null,
          }
          if (start) {
            const token = gesture.token
            task.delay(0.12, () => autoScroll(token))
          }
          redraw()
        }
      }
      return {
        cursor: lifted(group, id) ? 'grabbing' : session ? 'default' : 'grab',
        layout: true,
        raise: lifted(group, id),
        onDrag,
      }
    }

    return { insertion, lifted, preview, draggable }
  }
  return { forView, scroll }
}
