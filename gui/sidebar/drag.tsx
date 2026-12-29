import { relocation } from '../services/relocate'
import type { Host, Store, Row, ProjectRow, ScrollState, Placement } from '../types/types'
import { orderKey } from '../core/keys'
import { GROUP } from '../constants/groups'

const EDGE = { inset: 22, threshold: 5, startSeconds: 0.12, repeatSeconds: 0.16 } as const
const DROP_DISTANCE = 36
const HEADER_THRESHOLD = 26

// Centers are measured in scroll-content coordinates. Project
// headers are valid cross-project targets even when their
// children are folded.
export interface Target {
  id: string
  center: number
  project?: ProjectRow
  header?: boolean
}

// A gesture records its origin separately from the current
// destination. The preview follows the source while an insertion
// mark can appear in another project.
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

// Preserve the gesture across redraws. Each render supplies fresh
// target positions for the groups and rows that are currently expanded.
export function dragController(host: Host, store: Store, redraw: () => void, selecting: () => boolean) {
  let gesture: Gesture | null = null
  const scroll: ScrollState = { offset: 0, height: 0, step: () => false, moved: () => gesture?.retarget?.() }

  const relocate = relocation(host, store)

  // A delayed scroll step can outlive the drag that scheduled it.
  // Match by token so even a new drag of the same row cannot
  // inherit the old loop.
  function autoScroll(token: object) {
    if (gesture?.token !== token || !gesture.edge) return
    if (scroll.step(gesture.edge)) task.delay(EDGE.repeatSeconds, () => autoScroll(token))
  }

  function forView(server: string | null, searching: boolean) {
    // A session can appear in several groups at once. Scope the
    // insertion marker to the destination list so a matching key
    // elsewhere stays unmarked.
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
    // Delay the floating preview until the pointer has moved far enough
    // to distinguish dragging from a slightly unsteady click.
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

    // Search and batch mode never attach drag handlers. Also check the
    // live selection and server during movement because the original
    // handler may outlive its render.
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
        // The pointer delta is relative to the viewport. Include the scroll
        // distance since press to keep the session centered over the
        // correct content row.
        const y = origin.center + dy
        const nearest = rows.reduce((a, b) => (Math.abs(b.center - y) < Math.abs(a.center - y) ? b : a), origin)
        // A project header is a destination only when changing projects.
        // Reject drops far from every row so empty space cannot silently
        // reorder a session.
        const cross = session && nearest.project && nearest.project.id !== session.projectId
        const outside = session && (Math.abs(nearest.center - y) > DROP_DISTANCE || (nearest.header && !cross))
        // Expanded groups can be taller than the viewport. Allow a
        // deliberate header drag to reach the adjacent header without
        // crossing every child row.
        const adjacent = rows[rows.indexOf(origin) + Math.sign(e.dy)]
        const to = outside
          ? id
          : !session && nearest === origin && Math.abs(dy) >= HEADER_THRESHOLD && adjacent
            ? adjacent.id
            : nearest.id
        const after = cross ? nearest.header || y > nearest.center : dy > 0
        // Commit exactly once on release. Reordering inside a list is
        // local; crossing a project boundary requires a separate server
        // move and confirmation.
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
          // Start scrolling within 22 px of either edge. Ignore motion of
          // five pixels or less so clicking a row near the boundary leaves
          // the viewport still.
          const edge =
            session && Math.abs(e.dy) > EDGE.threshold
              ? pos < EDGE.inset
                ? -1
                : pos > scroll.height - EDGE.inset
                  ? 1
                  : 0
              : 0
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
            // Scrolling can move a different target under a stationary pointer.
            // Replay the original pointer delta against the new scroll offset
            // after each step.
            retarget: session ? () => onDrag({ phase: 'move', dy: delta }) : null,
          }
          if (start) {
            const token = gesture.token
            task.delay(EDGE.startSeconds, () => autoScroll(token))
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
