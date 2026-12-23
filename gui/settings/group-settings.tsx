import type { Host, Group, Store, Config, ProjectRow, SummaryField, Groups, Preferences, Snapshot } from '../types/types'
import { tr } from '../i18n/index'
import ui from '@opencode/ui'
import { labels } from '../core/groups'
import { button, weak, check, select, movable } from '../components/controls'
import { DAY_MS, sorts, formats, eligible } from '../core/query'
import { summaryNames, summaryItems, inlineSummary, loadRow, rowInfo } from '../components/display'
import { badge } from '../components/icons'
import { block, setting, segments } from '../components/forms'
import type { numericInputs } from '../components/forms'
import type { picker } from '../components/color'
// 每组独立预览 10 条；项目分组的所有项目共享这 10 个名额。
const previewLimit = 10
function sample(key: Group) {
  const [running, pending, error, projects, sessions, unread] = {
    running: [3, 2, 0, 2, 3, 0],
    unread: [0, 2, 2, 3, 6, 6],
    projects: [2, 2, 2, 4, 13, 5],
    recent: [2, 2, 2, 3, 13, 5],
    chats: [1, 2, 0, 0, 6, 0],
  }[key]
  return { running, pending, error, projects, sessions, unread }
}

interface GroupView {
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
export function groupSettings(only: Group, view: GroupView) {
  const { p, g, snap, host, dispatch, spinner, colors, pages, started, redraw, showIcons } = view
  const names = summaryNames()
  const now = host.svc('System').Now(),
    offset = (ms: number) => host.svc('System').UtcOffset(ms)
  function colorButton(
    key: string,
    c: Record<string, string>,
    patch: (v: Record<string, string>) => void,
    only: string,
  ) {
    return (
      <row
        key={'color-' + only + '-' + key}
        w={28}
        h={26}
        center={true}
        radius={6}
        focusable={true}
        role="button"
        label={tr('color.choose')}
        help={tr('color.choose')}
        hover="surface-hover"
        onPress={() => colors.open(c[key], (value) => patch({ [key]: value }))}
      >
        <box w={17} h={17} radius={9} fill={ui.hex(c[key])} border="border-weak" borderWidth={1} />
      </row>
    )
  }

  const c = p.config[only],
    status = only === 'running' || only === 'unread',
    project = only === 'projects'
  const patch = (values: Partial<Config>) => {
    pages.delete(only)
    dispatch({ only, patch: values })
  }
  const flag = (k: string, name: string) => check(name, c[k as keyof Config], (v) => patch({ [k]: v }))
  const parts: UiNode[] = []
  function chips(
    field: string,
    order: string[],
    active: string[],
    titles: Record<string, string>,
    save: (order: string[], active: string[]) => void,
  ) {
    return order.map((k) =>
      movable(
        only + '-' + field,
        order,
        k,
        <row gap={3} align="center" px={5} py={2} radius={6} fill="surface-2">
          <text size={11} color="text-weaker">
            {'⠿'}
          </text>
          {check(titles[k], active.includes(k), (v) =>
            save(
              order,
              order.filter((x) => (x === k ? v : active.includes(x))),
            ),
          )}
        </row>,
        (xs) =>
          save(
            xs,
            xs.filter((x) => active.includes(x)),
          ),
      ),
    )
  }
  function preview(title: string, n: Record<string, number>, item?: Pick<ProjectRow, 'key' | 'name'>) {
    const field = item ? 'projectSummary' : 'headerSummary'
    return (
      <row gap={6} align="center" py={4}>
        {item ? badge(ui, p, item) : null}
        <text size={12} weight="medium">
          {title}
        </text>
        {inlineSummary(summaryItems(c, n, field), { shrink: true, minW: 0 })}
      </row>
    )
  }
  function summary(field: SummaryField, title: string) {
    const order = c[field]!,
      shown = c[`${field}Shown`]!,
      enabled = c[`${field}Parts`]!,
      ink = c[`${field}DotColors`]!
    parts.push(
      setting(
        tr('display.order', { title }),
        tr('display.orderHint'),
        chips(
          field,
          order,
          order.filter((k) => shown[k]),
          names,
          (xs, on) =>
            patch({
              [field]: xs,
              [field + 'Shown']: Object.fromEntries(xs.map((k) => [k, on.includes(k)])),
            }),
        ),
      ),
    )
    for (const k of order) {
      const xs = enabled[k],
        plain = k === 'projects' || k === 'sessions'
      const all = Array.from(new Set([...xs, ...(plain ? [] : ['dot']), 'number', 'text']))
      parts.push(
        setting(
          title + ' · ' + names[k],
          k === 'pending' ? tr('status.pendingHint') : k === 'error' ? tr('status.errorHint') : null,
          [
            ...chips(
              field + '-' + k,
              all,
              xs,
              { dot: k === 'unread' ? tr('display.dot') : tr('display.icon'), number: tr('display.count'), text: 'Aa' },
              (_, on) => patch({ [field + 'Parts']: { ...enabled, [k]: on } }),
            ),
            colorButton(k, ink, (v) => patch({ [field + 'DotColors']: { ...ink, ...v } }), only + '-' + field),
          ],
        ),
      )
    }
  }
  function range(k: 'createdDays' | 'updatedDays', title: string) {
    parts.push(
      setting(
        title,
        k === 'createdDays'
          ? tr('filter.createdHint')
          : tr('filter.updatedHint'),
        spinner(only + '-' + k, title, 'unit.day', c[k], 0, 9999, (value) => patch({ [k]: value })),
      ),
    )
  }
  const examples = [preview(labels[only], sample(only))]
  parts.push(block(tr('group.headerPreview', { name: labels[only] }), null, <col gap={4}>{examples}</col>))
  summary('headerSummary', tr('group.header'))
  parts.push(
    setting(
      tr('sort.title'),
      tr('sort.dragHint'),
      select(
        tr('sort.title'),
        sorts().map((name, i) => [i + 1, name]),
        c.sort,
        (v) => patch({ sort: +v }),
        { w: 160 },
      ),
    ),
  )
  if (!status) {
    parts.push(
      setting(
        tr('sort.priority'),
        tr('sort.pinned'),
        chips(
          'priority',
          Array.from(new Set([...c.priority, 'running', 'unread'])),
          c.priority,
          { running: tr('sort.runningFirst'), unread: tr('sort.unreadFirst') },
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
      spinner(only + '-maxRows', tr('page.size'), 'unit.session', c.maxRows, 1, 9999, (maxRows) => patch({ maxRows })),
    ),
  )
  if (!status)
    parts.push(
      setting(
        tr('filter.exceptions'),
        tr('filter.exceptionsHint'),
        flag('keep', tr('filter.alwaysShow')),
      ),
    )
  if (project) switchRow('showEmptyProjects', tr('project.showEmpty'))
  const lists = project
    ? g.projects.filter((x) => c.showEmptyProjects || x.children.length)
    : [{ key: only, name: labels[only], children: g[only] }]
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
    const all = eligible(list.children, c, now, status, false, p.orders[snap.server + ':' + list.key])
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
    const changePage = (n: number) => {
      limits.set(list.key, n)
      redraw()
    }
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
  parts.push(
    block(
      tr('page.preview', { limit: c.maxRows }),
      null,
      <col w="full" gap={4}>
        {rows.length ? rows : [weak(tr('project.empty'))]}
      </col>,
    ),
  )
  function switchRow(k: 'showEmptyProjects' | 'duration' | 'unreadDuration' | 'line', title: string) {
    parts.push(
      setting(title, null, <switch label={title} checked={!!c[k]} onChange={(e) => patch({ [k]: e.checked })} />),
    )
  }
  if (only !== 'unread') switchRow('duration', tr('time.showRunning'))
  if (only !== 'running') switchRow('unreadDuration', tr('time.showLast'))
  const field = project ? 'projectSummary' : 'headerSummary'
  const statuses = (c[field] ?? []).filter((k) => k !== 'projects' && k !== 'sessions')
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
  if (c.line) {
    const order = c.reverse ? ['updated', 'created'] : ['created', 'updated']
    parts.push(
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
              {flag(k + 'Label', 'Aa')}
            </row>,
            (xs) => patch({ reverse: xs[0] === 'updated' }),
          ),
        ),
      ),
    )
    parts.push(
      setting(
        tr('time.format'),
        null,
        segments(
          tr('time.format'),
          formats().map((name, i) => [i, name]),
          c.format,
          (v) => patch({ format: +v }),
        ),
      ),
    )
    if (!c.format)
      parts.push(
        setting(
          tr('time.relativeRange'),
          tr('time.relativeHint'),
          spinner(only + '-relativeDays', tr('time.relativeRange'), 'unit.day', c.relativeDays, 1, 9999, (relativeDays) =>
            patch({ relativeDays }),
          ),
        ),
      )
  }
  // 预览使用固定时间差：6 天前创建、3 秒前更新，每行耗时相差 9 秒。
  const samples = [{ busy: true, pending: true }, { unread: true, error: true }, {}]
  parts.push(
    block(
      tr('session.preview'),
      null,
      <col gap={6}>
        {samples.map((sample, i) => {
          const row = rowInfo(
            {
              ...sample,
              busy: sample.busy || only === 'running',
              unread: sample.unread || only === 'unread',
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
                  {[tr('sample.check'), tr('sample.organize'), tr('sample.update')][i]}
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
  if (project) {
    const previews = ['opencode-plugins', tr('sample.project'), ...(c.showEmptyProjects ? [tr('sample.empty')] : [])].map(
      (name, i) => {
        const item = { name, key: 'sample-' + i }
        return preview(
          item.name,
          [{ running: 1, pending: 2, sessions: 6, unread: 3 }, { sessions: 5, error: 2, unread: 2 }, {}][i],
          item,
        )
      },
    )
    parts.push(block(tr('project.preview'), null, <col gap={4}>{previews}</col>))
    summary('projectSummary', tr('project.row'))
    parts.push(setting(tr('settings.icons'), null, button(tr('project.editIcon'), showIcons)))
  }
  return parts
}

export { sample }
