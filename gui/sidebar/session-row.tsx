import ui from '@opencode/ui'
import { tr } from '../i18n/index'
import { toggle } from '../core/ordering'
import type { Host, Row } from '../types/types'
import type { actions } from '../services/actions'
import type { Batch, batchControls } from './batch-menu'
import type { dragController, Target } from './drag'
import type { sessionList } from './session-list'
import { sessionContent } from './session-content'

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
  // 分组时已把项目名写入会话；独立会话不需要再遍历所有项目。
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
  const wrapper: UiFrameProps = {
    key: key + '-' + row.key,
    w: 'full',
    cursor: lifted ? 'grabbing' : 'default',
    onPress: press,
    onContextMenu: batch ? context.batchMenu : (event) => ops.menu(event, row, sorted),
  }
  // 可拖动行由外层处理右键和抬升，内层接收拖动事件。搜索和批量模式只需一层。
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
