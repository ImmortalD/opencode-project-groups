import { paginationPreview } from './pagination-preview'
import { GROUP, PRIORITIES, isStatus, isStatusGroup } from '../constants/groups'
import { LIMITS, SORT, FORMAT, option } from '../constants/options'
import { orderedChecks, summarySettings } from './summary-settings'
import type { Host, Group, Store, Config, Groups, Preferences, Snapshot } from '../types/types'
import { tr } from '../i18n/index'
import { labels } from '../core/groups'
import { button, weak, check, select, movable } from '../components/controls'
import { DAY_MS, sorts, formats } from '../core/query'
import { summaryNames, rowInfo } from '../components/display'
import { block, setting, segments, separatedRows } from '../components/forms'
import type { numericInputs } from '../components/forms'
import type { picker } from '../components/color'

// Fixed counts make the header examples useful even on a new server
// with no sessions.
const samplesByGroup = {
  running: { running: 3, pending: 2, error: 0, projects: 2, sessions: 3, unread: 0, input: 1 },
  unread: { running: 0, pending: 2, error: 2, projects: 3, sessions: 6, unread: 6, input: 2 },
  projects: { running: 2, pending: 2, error: 2, projects: 4, sessions: 13, unread: 5, input: 3 },
  recent: { running: 2, pending: 2, error: 2, projects: 3, sessions: 13, unread: 5, input: 3 },
  chats: { running: 1, pending: 2, error: 0, projects: 0, sessions: 6, unread: 0, input: 1 },
}
const sample = (key: Group) => samplesByGroup[key]

// Pass shared editor and preview state into each expanded section.
// This keeps transient settings interactions separate from live
// sidebar pagination.
export interface GroupView {
  p: Preferences
  g: Groups
  snap: Snapshot
  host: Host
  dispatch: Store['dispatch']
  spinner: ReturnType<typeof numericInputs>['spinner']
  colors: ReturnType<typeof picker>
  pages: Map<Group, { signature: string; limits: Map<string, number> }>
  started: number
  redraw: () => void
  showIcons: () => void
}

// A section edits exactly one group. Status groups and the project
// tree have different choices but use the same saved configuration shape.
export function groupSettings(only: Group, view: GroupView) {
  const { p, host, dispatch, spinner, colors, pages, started, showIcons } = view
  const names = summaryNames()
  const now = host.svc('System').Now(),
    offset = (ms: number) => host.svc('System').UtcOffset(ms)
  const c = p.config[only],
    status = isStatusGroup(only),
    project = only === GROUP.PROJECTS
  const patch = (values: Partial<Config>) => {
    pages.delete(only)
    dispatch({ only, patch: values })
  }
  const flag = (k: 'keep' | 'created' | 'updated' | 'createdLabel' | 'updatedLabel', name: string) =>
    check(name, c[k], (v) => patch({ [k]: v }))
  const parts: UiNode[] = []
  const { preview, fields } = summarySettings(only, p, colors, patch)

  // Zero means unrestricted for these age filters. Creation and
  // update limits are independent and can both apply to one session.
  function range(k: 'createdDays' | 'updatedDays', title: string) {
    parts.push(
      setting(
        title,
        k === 'createdDays' ? tr('filter.createdHint') : tr('filter.updatedHint'),
        spinner(only + '-' + k, title, 'unit.day', c[k], LIMITS.filterDays.min, LIMITS.filterDays.max, (value) =>
          patch({ [k]: value }),
        ),
      ),
    )
  }
  const examples = [preview(labels[only], sample(only))]
  parts.push(block(tr('group.headerPreview', { name: labels[only] }), null, <col gap={4}>{examples}</col>))
  parts.push(...fields('headerSummary', tr('group.header')))
  parts.push(
    setting(
      tr('sort.title'),
      tr('sort.dragHint'),
      select(tr('sort.title'), sorts(), c.sort, (v) => patch({ sort: option(SORT, +v, c.sort) }), { w: 160 }),
    ),
  )
  // Running and Unread derive membership from live state. Omit
  // controls for filters and priorities that their lists ignore.
  if (!status) {
    parts.push(
      setting(
        tr('sort.priority'),
        tr('sort.pinned'),
        orderedChecks(
          only + '-priority',
          Array.from(new Set([...c.priority, ...PRIORITIES])),
          c.priority,
          {
            running: tr('sort.runningFirst'),
            unread: tr('sort.unreadFirst'),
            input: tr('sort.inputFirst'),
          },
          (_, priority) => patch({ priority }),
        ),
      ),
    )
    range('updatedDays', tr('time.updated'))
    range('createdDays', tr('time.created'))
  }
  parts.push(
    setting(
      tr('page.size'),
      tr('page.sizeHint'),
      spinner(
        only + '-maxRows',
        tr('page.size'),
        'unit.session',
        c.maxRows,
        LIMITS.maxRows.min,
        LIMITS.maxRows.max,
        (maxRows) => patch({ maxRows }),
      ),
    ),
  )
  if (!status)
    parts.push(
      setting(tr('filter.exceptions'), tr('filter.exceptionsHint'), flag('keep', tr('filter.alwaysShow'))),
    )
  if (project) switchRow('showEmptyProjects', tr('project.showEmpty'))
  parts.push(paginationPreview(only, view, now))

  // Build switches from the current group's values so the preview and
  // persisted options change together on the next redraw.
  function switchRow(k: 'showEmptyProjects' | 'duration' | 'unreadDuration' | 'line', title: string) {
    parts.push(
      setting(title, null, <switch label={title} checked={!!c[k]} onChange={(e) => patch({ [k]: e.checked })} />),
    )
  }
  if (only !== GROUP.UNREAD) switchRow('duration', tr('time.showRunning'))
  if (only !== GROUP.RUNNING) switchRow('unreadDuration', tr('time.showLast'))
  const field = project ? 'projectSummary' : 'headerSummary'
  // Counter-only entries such as total sessions cannot be enabled as
  // per-session icons. Keep the remaining choices in summary order.
  const statuses = (c[field] ?? []).filter(isStatus)
  parts.push(
    setting(
      tr('session.statusIcons'),
      tr('status.selectHint', { source: tr(project ? 'project.row' : 'group.header') }),
      statuses.map((k) =>
        check(names[k], c.sessionStatuses.includes(k), (on) =>
          patch({ sessionStatuses: statuses.filter((v) => (v === k ? on : c.sessionStatuses.includes(v))) }),
        ),
      ),
    ),
  )
  switchRow('line', tr('time.show'))
  const timeRows: UiNode[] = []
  // The second line owns its field and formatting controls. Hiding it
  // preserves the user's format choices for later use.
  if (c.line) {
    const order: ('created' | 'updated')[] = c.reverse ? ['updated', 'created'] : ['created', 'updated']
    timeRows.push(
      setting(
        tr('time.order'),
        tr('time.orderHint'),
        order.map((k) =>
          movable(
            only + '-dates',
            order,
            k,
            <row gap={4} align="center" px={6} py={2} radius={6} fill="surface-2">
              {weak('⠿')}
              {flag(k, k === 'created' ? tr('time.created') : tr('time.updated'))}
              {flag(`${k}Label`, 'Aa')}
            </row>,
            (xs) => patch({ reverse: xs[0] === 'updated' }),
          ),
        ),
      ),
    )
    timeRows.push(
      setting(
        tr('time.format'),
        null,
        segments(tr('time.format'), formats(), c.format, (v) => patch({ format: option(FORMAT, +v, c.format) })),
      ),
    )
    if (c.format === FORMAT.SMART)
      timeRows.push(
        setting(
          tr('time.relativeRange'),
          tr('time.relativeHint'),
          spinner(
            only + '-relativeDays',
            tr('time.relativeRange'),
            'unit.day',
            c.relativeDays,
            LIMITS.relativeDays.min,
            LIMITS.relativeDays.max,
            (relativeDays) => patch({ relativeDays }),
          ),
        ),
      )
  }
  // Use stable example ages: created six days ago and updated three
  // seconds ago. Stagger durations by nine seconds so neighboring
  // samples are distinguishable.
  const samples = [
    { title: tr('sample.check'), busy: true, pending: true },
    { title: tr('sample.organize'), unread: true, error: true },
    ...(only === GROUP.RUNNING ? [] : [{ title: tr('sample.typing'), input: true }]),
    { title: tr('sample.update') },
  ]
  timeRows.push(
    block(
      tr('session.preview'),
      null,
      <col gap={6}>
        {samples.map((sample, i) => {
          const row = rowInfo(
            {
              ...sample,
              busy: sample.busy || only === GROUP.RUNNING,
              unread: sample.unread || only === GROUP.UNREAD,
              started,
              duration: (31 + i * 9) * 1000,
              created: now - 6 * DAY_MS,
              updated: now - 3000,
            },
            only,
            c,
            now,
            offset,
          )
          return (
            <col gap={2}>
              <row align="center" gap={5}>
                {row.icons}
                <text size={12} grow={1}>
                  {sample.title}
                </text>
                {row.time}
              </row>
              {row.info ? weak(row.info) : null}
            </col>
          )
        })}
      </col>,
    ),
  )
  // Replace this region only when the number of time controls
  // changes. This prevents the preview from inheriting old control
  // positions and preserves focus on ordinary edits.
  parts.push(
    <col key={'time-rows-' + timeRows.length} w="full" gap={0} layout={false} enter="none" exit="none">
      {separatedRows(timeRows)}
    </col>,
  )
  // Include an empty example only when empty projects are enabled.
  // Its zero counters show how the header looks without session activity.
  if (project) {
    const previews = [
      'opencode-plugins',
      tr('sample.project'),
      ...(c.showEmptyProjects ? [tr('sample.empty')] : []),
    ].map((name, i) => {
      const item = { name, key: 'sample-' + i }
      return preview(
        item.name,
        [
          { running: 1, pending: 2, sessions: 6, unread: 3, input: 1 },
          { sessions: 5, error: 2, unread: 2, input: 2 },
          {},
        ][i],
        item,
      )
    })
    parts.push(block(tr('project.preview'), null, <col gap={4}>{previews}</col>))
    parts.push(...fields('projectSummary', tr('project.row')))
    parts.push(setting(tr('settings.icons'), null, button(tr('project.editIcon'), showIcons)))
  }
  return parts
}

export { sample }
