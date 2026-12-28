import { tr } from '../i18n/index'
import { labels } from '../core/groups'
import { orderKey } from '../core/keys'
import { eligible } from '../core/query'
import { weak } from '../components/controls'
import { loadRow } from '../components/pagination'
import { block } from '../components/forms'
import type { Group } from '../types/types'
import type { GroupView } from './group-settings'
import { GROUP, isStatusGroup } from '../constants/groups'

// Each group gets ten preview slots. All projects share that budget
// so a large project tree cannot overwhelm the settings page.
const previewLimit = 10
export function paginationPreview(only: Group, view: GroupView, now: number) {
  const { g, p, snap, pages, redraw } = view
  const c = p.config[only]
  const project = only === GROUP.PROJECTS
  const status = isStatusGroup(only)
  const lists = project
    ? g.projects.filter((x) => c.showEmptyProjects || x.children.length)
    : [{ key: only, name: labels[only], children: g[only] }]
  // Changing servers or editing this group invalidates its preview
  // limits. Redraws caused by another section leave them intact.
  const signature = JSON.stringify([snap.server, c])
  if (pages.get(only)?.signature !== signature) pages.set(only, { signature, limits: new Map() })
  const limits = pages.get(only)!.limits,
    rows = []
  let remaining = previewLimit
  for (const list of lists) {
    if (!remaining) {
      rows.push(weak('...'))
      break
    }
    // Use the sidebar's eligibility and ordering rules before clipping
    // the example. The denominator remains the real filtered count.
    const all = eligible(list.children, c, now, status, false, p.orders[orderKey(snap.server, list.key)])
    const requested = limits.get(list.key) || c.maxRows
    const shown = all.slice(0, Math.min(requested, remaining))
    remaining -= shown.length
    rows.push(weak(list.name + ' · ' + shown.length + ' / ' + all.length))
    if (!shown.length) rows.push(weak(tr('session.empty')))
    for (const x of shown)
      rows.push(
        <row gap={6} align="center" h={26}>
          <text size={12} grow={1} shrink={true} truncate={true}>
            {x.title || tr('session.new')}
          </text>
          {weak(
            [
              x.pin && tr('session.pin'),
              x.busy && tr('group.running'),
              x.unread && tr('group.unread'),
              x.pending && tr('status.pending'),
              x.error && tr('status.errors'),
              !project && x.projectName,
            ]
              .filter(Boolean)
              .join(' · '),
          )}
        </row>,
      )
    // Preview actions update only this list's local limit. They must
    // never change how far the user has expanded the live sidebar.
    const changePage = (n: number) => {
      limits.set(list.key, n)
      redraw()
    }
    // At the preview cap, More would have no visible effect. Keep the
    // way back to the first page and mark the omitted tail once.
    const clipped = !remaining && shown.length < all.length
    if (clipped) {
      if (requested > c.maxRows)
        rows.push(
          <row
            role="button"
            label={tr('page.first')}
            focusable={true}
            hover="surface-hover"
            onPress={() => changePage(c.maxRows)}
          >
            {weak(tr('page.first'))}
          </row>,
        )
    } else if (all.length > c.maxRows) rows.push(loadRow(shown.length, all.length, c.maxRows, changePage))
    if (all.length < list.children.length)
      rows.push(weak(tr('filter.hidden', { count: list.children.length - all.length })))
    if (clipped) {
      rows.push(weak('...'))
      break
    }
  }
  return block(
    tr('page.preview', { limit: c.maxRows }),
    null,
    <col w="full" gap={4}>
      {rows.length ? rows : [weak(tr('project.empty'))]}
    </col>,
  )
}
