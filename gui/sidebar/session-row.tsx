import ui from '@opencode/ui'
import { tr } from '../i18n/index'
import { toggle } from '../core/ordering'
import type { Host, Row } from '../types/types'
import type { actions } from '../services/actions'
import type { Batch, batchControls } from './batch-menu'
import type { dragController, Target } from './drag'
import type { sessionList } from './session-list'
import { sessionContent } from './session-content'

// A virtual row can be mounted later than the list was assembled.
// Keep access to the active batch and selection through callbacks
// for that reason.
interface RowContext {
  host: Host
  ops: ReturnType<typeof actions>
  drag: ReturnType<ReturnType<typeof dragController>['forView']>
  batchMenu: ReturnType<typeof batchControls>['batchMenu']
  batch: () => Batch | null
  redraw: () => void
  now: number
  searching: boolean
  animateRunning: boolean
  selected: (row: Row) => boolean
}

// Combine one session with its list-specific layout and gestures. A
// session displayed in Recent can have a different order and
// appearance under its project.
export function sessionRow(
  context: RowContext,
  list: ReturnType<typeof sessionList>,
  positions: Target[],
  row: Row,
) {
  const { host, ops, drag, searching, now } = context
  const { key, listKey, group, config, height, indent, sorted, move } = list
  const title = row.title || tr('session.new')
  const batch = context.batch()
  // Grouping already resolved the project name. Standalone sessions
  // can use the fallback label without searching the project list again.
  const { help, children } = sessionContent(
    host,
    ops,
    row,
    title,
    row.projectName || tr('scope.none'),
    group,
    config,
    now,
    searching,
    !!batch,
    context.animateRunning,
  )
  // Read the batch at press time. The row owns the toggle and its
  // checkbox is presentational, so clicking either area changes
  // selection exactly once.
  const press = () => {
    const current = context.batch()
    if (!current) return ops.opened(row)
    if (!current.busy) {
      current.selected = toggle(current.selected, row.key)
      context.redraw()
    }
  }
  const manual = !searching && !batch
  const lifted = drag.lifted(listKey, row.key)
  // Include the list identity in the native row key. Different
  // appearances of the same session need separate focus, hover
  // and drag targets.
  const wrapper: UiFrameProps = {
    key: key + '-' + (row.draftTab ? row.id : row.key),
    w: 'full',
    cursor: lifted ? 'grabbing' : 'default',
    onPress: press,
    onContextMenu: batch ? context.batchMenu : (event) => ops.menu(event, row, sorted),
  }
  // For draggable rows, the outer frame owns the context menu and
  // stacking while the inner row handles the gesture. Search and
  // batch rows need only one layer.
  const content = manual ? ui.row : ui.frame
  const node = content(
    {
      w: 'full',
      h: height,
      py: 4,
      pl: indent,
      pr: 4,
      ...(manual ? drag.draggable(listKey, positions, row.key, move, row) : { ...wrapper, direction: 'row' }),
      gap: 4,
      align: 'center',
      radius: 6,
      focusable: true,
      hover: 'surface-hover',
      hoverGroup: true,
      fill: lifted ? 'surface-2' : context.selected(row) ? 'surface-selected' : undefined,
      help,
      onPress: press,
    },
    [
      batch ? <checkbox text="" presentation={true} checked={batch.selected.includes(row.key)} /> : null,
      ...children,
      drag.insertion(listKey, row.key),
      drag.preview(listKey, row.key, title, height),
    ],
  )
  return manual ? (
    <frame {...wrapper} raise={lifted} layout={true}>
      {node}
    </frame>
  ) : (
    node
  )
}
