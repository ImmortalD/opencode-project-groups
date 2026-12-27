import type { Host, Store, Group, Groups, Point, Row } from '../types/types'
import { tr, selectionLabel } from '../i18n/index'
import { GROUP } from '../constants/groups'
import { groups, decorate, labels } from '../core/groups'
import { button } from '../components/controls'
import { BATCH_HEIGHT } from '../constants/metrics'
import type { actions } from '../services/actions'
export interface Batch {
  key: string
  name: string
  server: string | null
  selected: string[]
  folded: string[]
  before: Record<string, number>
  busy: boolean
}
export function isSessionGroup(key: string): key is Exclude<Group, typeof GROUP.PROJECTS> {
  return key !== GROUP.PROJECTS && Object.prototype.hasOwnProperty.call(labels, key)
}
export function batchRows(g: Groups, key: string) {
  if (key === GROUP.PROJECTS) return g.projects.flatMap((x) => x.children)
  return isSessionGroup(key) ? g[key] : (g.projects.find((x) => x.key === key)?.children ?? [])
}

// 菜单打开后项目或服务器可能变化。确认写入时重新检查范围，不能只依赖渲染快照。
export function batchControls(
  host: Host,
  store: Store,
  ops: ReturnType<typeof actions>,
  redraw: () => void,
  exitBatch: () => void,
  current: () => Batch | null,
  scopeRows: Row[],
  displayed: Row[],
) {
  function scopeFor(b: Batch) {
    if (!b || b.server !== host.current()) return []
    const p = store.get(),
      g = groups(decorate(host.snapshot(), p))
    return batchRows(g, b.key)
  }
  function selectedKeys(b: Batch) {
    const keys = new Set(b.selected)
    return scopeRows.filter((x) => keys.has(x.key)).map((x) => x.key)
  }
  async function batchMenu(e: Partial<Point>) {
    const batch = current()
    if (!batch || batch.busy) return
    const b = batch,
      keys = displayed.map((x) => x.key)
    const all = keys.length > 0 && keys.every((k) => b.selected.includes(k))
    const targets = selectedKeys(b)
    const actions = [
      ['read', tr('batch.read')],
      ['unread', tr('batch.unread')],
      ['archive', tr('action.archive')],
      ['delete', tr('action.delete')],
    ]
    const action = await host.svc('Menu').OpenAsync({
      x: e.x,
      y: e.y,
      items: [
        { id: 'all', title: all ? tr('batch.deselect') : tr('batch.select'), enabled: keys.length > 0 },
        { kind: 'separator' },
        ...actions.map(([id, title]) => ({ id, title, enabled: targets.length > 0, danger: id === 'delete' })),
      ],
    })
    if (!action || current() !== b || b.busy || b.server !== host.current()) return
    if (action === 'all') {
      b.selected = all
        ? b.selected.filter((k) => !keys.includes(k))
        : Array.from(new Set([...b.selected, ...keys]))
      redraw()
      return
    }
    if (!targets.length || !actions.some(([id]) => id === action)) return
    b.busy = true
    redraw()
    try {
      const result = await ops.run(scopeFor(b), targets, action, () => {
        if (current() !== b) return []
        return scopeFor(b)
          .filter((x) => b.selected.includes(x.key))
          .map((x) => x.key)
      })
      const live = new Set(scopeFor(b).map((x) => x.key))
      b.selected = b.selected.filter((k) => live.has(k) && !result.succeeded.includes(k))
    } finally {
      b.busy = false
      redraw()
    }
  }
  function toolbar(batch: Batch) {
    const n = selectedKeys(batch).length
    return (
      <frame
        key="batch-toolbar"
        direction="col"
        w="full"
        h={BATCH_HEIGHT}
        align="start"
        gap={2}
        onContextMenu={batchMenu}
        help={tr('batch.hint')}
      >
        <row w="full" h={18} align="center" pl={9}>
          <text size={12} color="text-weak" shrink={true} truncate={true}>
            {selectionLabel(
              isSessionGroup(batch.key) || batch.key === GROUP.PROJECTS ? labels[batch.key] : batch.name,
              n,
            )}
          </text>
        </row>
        {button(tr('action.exit'), exitBatch, {
          key: 'batch-exit',
          disabled: batch.busy,
          help: tr('batch.exit'),
        })}
      </frame>
    )
  }

  return { batchMenu, toolbar }
}
