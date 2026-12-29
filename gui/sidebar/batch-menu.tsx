import type { Host, Store, Group, Groups, Point, Row, Search } from '../types/types'
import { tr, selectionLabel } from '../i18n/index'
import { GROUP } from '../constants/groups'
import { labels } from '../core/groups'
import { isSessionAction } from '../core/batch'
import { filteredGroups } from './list-cache'
import { BATCH_HEIGHT } from '../constants/metrics'
import type { actions } from '../services/actions'

// One batch owns a fixed group or project on one server. The query
// stays live because the editor remains usable during selection
// and confirmation.
export interface Batch {
  key: string
  name: string
  server: string | null
  selected: Set<string>
  folded: string[]
  before: Record<string, number>
  busy: boolean
  currentQuery: () => Search | null
}
export function isSessionGroup(key: string): key is Exclude<Group, typeof GROUP.PROJECTS> {
  return key !== GROUP.PROJECTS && Object.prototype.hasOwnProperty.call(labels, key)
}

// A whole-projects batch spans every project, whereas a single
// project uses its server-qualified key. A missing project must
// yield an empty scope.
export function batchRows(g: Groups, key: string) {
  if (key === GROUP.PROJECTS) return g.projects.flatMap((x) => x.children)
  return isSessionGroup(key) ? g[key] : (g.projects.find((x) => x.key === key)?.children ?? [])
}

// The active server and project membership can change while the
// menu is open. Rebuild the allowed scope at confirmation time
// before sending writes.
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
    const { g } = filteredGroups(host.snapshot(), store.get(), b.currentQuery())
    return batchRows(g, b.key)
  }

  // Count checked keys only while their sessions remain in the
  // current scope. A stale selection must not inflate a
  // destructive confirmation.
  function selectedKeys(b: Batch) {
    return scopeRows.filter((x) => b.selected.has(x.key)).map((x) => x.key)
  }
  async function batchMenu(e: Partial<Point>) {
    const batch = current()
    if (!batch || batch.busy) return
    // Select All follows visible rows. Collapsing a project still leaves its
    // previously checked sessions in scope for explicit actions.
    const b = batch,
      keys = displayed.map((x) => x.key)
    const all = keys.length > 0 && keys.every((k) => b.selected.has(k))
    const targets = selectedKeys(b)
    const hasDraft = scopeRows.some((row) => row.draftTab && b.selected.has(row.key))
    const actions = [
      ['read', tr('batch.read')],
      ['unread', tr('batch.unread')],
      ['archive', tr(hasDraft ? 'draft.archive' : 'action.archive')],
      ['delete', tr('action.delete')],
    ]
    const action = await host.svc('Menu').OpenAsync({
      x: e.x,
      y: e.y,
      items: [
        { id: 'all', title: all ? tr('batch.deselect') : tr('batch.select'), enabled: keys.length > 0 },
        { kind: 'separator' },
        ...actions.map(([id, title]) => ({
          id,
          title,
          enabled: targets.length > 0 && !(hasDraft && id === 'archive'),
          danger: id === 'delete',
        })),
        { kind: 'separator' },
        { id: 'exit', title: tr('action.exit') },
      ],
    })
    // Re-entering the same group creates a new batch. A delayed menu result
    // belongs to the original selection even when the group key still matches.
    if (!action || current() !== b || b.busy || b.server !== host.current()) return
    if (action === 'exit') return exitBatch()
    // Select All and Deselect All operate on the same displayed keys.
    // Preserve checks in temporarily folded sections when toggling the
    // visible subset.
    if (action === 'all') {
      for (const key of keys) {
        if (all) b.selected.delete(key)
        else b.selected.add(key)
      }
      redraw()
      return
    }
    if (!targets.length || !isSessionAction(action) || action === 'rename' || (hasDraft && action === 'archive'))
      return
    // Lock selection changes until this operation finishes. The finally
    // block releases the toolbar even when the host rejects a dialog
    // or request.
    b.busy = true
    redraw()
    try {
      const result = await ops.run(scopeFor(b), targets, action, () => {
        if (current() !== b) return []
        return scopeFor(b)
          .filter((x) => b.selected.has(x.key))
          .map((x) => x.key)
      })
      // Remove successful targets and sessions that left the scope. Keep
      // failures checked so the user can retry without selecting them again.
      const live = new Set(scopeFor(b).map((x) => x.key))
      for (const key of result.succeeded) b.selected.delete(key)
      for (const key of b.selected) if (!live.has(key)) b.selected.delete(key)
    } finally {
      b.busy = false
      redraw()
    }
  }

  // The count row also serves as the focus destination when the
  // originating header button disappears. Keep its menu available
  // even at zero selections.
  function toolbar(batch: Batch) {
    const n = selectedKeys(batch).length
    return (
      <frame
        key="batch-toolbar"
        focusable={true}
        w="full"
        h={BATCH_HEIGHT}
        align="center"
        pl={9}
        onContextMenu={batchMenu}
        help={tr('batch.hint')}
      >
        <text size={12} color="text-weak" shrink={true} truncate={true}>
          {selectionLabel(
            isSessionGroup(batch.key) || batch.key === GROUP.PROJECTS ? labels[batch.key] : batch.name,
            n,
          )}
        </text>
      </frame>
    )
  }

  return { batchMenu, toolbar }
}
