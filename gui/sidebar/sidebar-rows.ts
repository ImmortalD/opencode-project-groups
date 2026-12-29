import type { ListRow, Row, ProjectRow } from '../types/types'
import type { Target } from './drag'
import { ROW_GAP } from '../constants/metrics'
import { pageHeight } from '../components/display'
import { rowKey } from '../core/keys'
import { sessionRow } from './session-row'
import type { sessionList } from './session-list'

interface ListContext {
  nodes: ListRow[]
  top: number
  model: ReturnType<typeof sessionList>
  project?: ProjectRow
  projectTargets: Target[]
  rowContext: Parameters<typeof sessionRow>[0]
  displayed?: Row[]
  results?: { seen: Set<string>; indices: number[]; matches: Row[] }
}

// Virtual rows, drag hit testing and keyboard navigation must agree on
// the same insertion order even for rows outside the visible viewport.
export function appendSessions(context: ListContext) {
  const { nodes, model, project, projectTargets, rowContext, displayed, results } = context
  const { key, group, config: cfg, items, height, paged } = model
  let top = context.top
  const step = height + ROW_GAP
  // Share target positions across project lists to support
  // cross-project moves. Ordinary groups get isolated arrays to
  // prevent accidental cross-group drops.
  const positions = project ? projectTargets : []
  items.forEach((x, i) => positions.push({ id: x.key, center: top + i * step + height / 2, project }))
  top += items.length ? items.length * step : 16
  if (paged) top += pageHeight
  if (displayed) displayed.push(...items)
  items.forEach((x) => {
    // Store the first virtual row index for each matching session.
    // Arrow navigation then visits each result once and can scroll
    // directly to its first appearance.
    if (results && !results.seen.has(x.key)) {
      results.seen.add(x.key)
      results.indices.push(nodes.length)
      results.matches.push(x)
    }
    nodes.push({
      key: rowKey(key, x),
      height: step,
      clock: { session: x, config: cfg, group },
      render: () => sessionRow(rowContext, model, positions, x),
    })
  })
  return top
}
