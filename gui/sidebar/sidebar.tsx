import { tr } from '../i18n/index'
import { batchControls, batchRows, isSessionGroup, type Batch } from './batch-menu'
import { sessionContent } from './session-content'
import { searchBar } from './search-bar'
import { textWidth, TOOLBAR_HEIGHT, BATCH_HEIGHT, HEADER_HEIGHT, ROW_GAP } from '../constants/metrics'
import type { Host, Store, Group, Row, ProjectRow, WindowMetrics, LayoutObserver, ListRow } from '../types/types'
import ui from '@opencode/ui'
import { groups, labels, decorate, hasProject } from '../core/groups'
import { search, eligible, counts, rank, nextClockDelay } from '../core/query'
import { summaryItems, inlineSummary, loadRow, pageHeight } from '../components/display'
import { reorder, ordered, orderGroup } from '../core/preferences'
import { badge } from '../components/icons'
import { dragController, type Move, type Target } from './drag'
import type { SummaryItem } from '../components/display'
import { button, weak, toggle } from '../components/controls'
import { actions } from '../services/actions'
import { viewport } from './viewport'
import { sidebarWidth, sidebarHeight } from '../navigation/geometry'

// 宿主没有实际区域测量时预留 178 px 给顶部入口和外边距。
const estimatedHeight = (windowHeight: number) => Math.max(80, Math.round(windowHeight) - 178)
function fallbackHeight(host: Host, metrics: WindowMetrics) {
  const observed = Number(metrics?.height)
  if (Number.isFinite(observed) && observed > 0) {
    return estimatedHeight(observed)
  }
  try {
    const bounds = host.svc('Windows')?.ParentBounds?.()
    const height = Number(bounds?.height),
      scale = Number(bounds?.scale)
    if (Number.isFinite(height) && height > 0) {
      const logical = height / (Number.isFinite(scale) && scale > 0 ? scale : 1)
      return estimatedHeight(logical)
    }
  } catch {}
  return 540
}

function registerSidebar(
  ctx: WindowContext,
  host: Host,
  changed: ScriptSignal,
  store: Store,
  layout: LayoutObserver,
  metrics: WindowMetrics,
) {
  const editor = ctx.CreateEditor(),
    system = host.svc('System')
  const clock = ctx.CreateSignal()
  let clockPending = false,
    clockTimer: TaskHandle | null = null,
    clockDelay = 0
  function scheduleClock(delay: number | null) {
    if (delay == null) {
      if (!clockPending) return
      clockTimer?.cancel?.()
      clockPending = false
      clockTimer = null
      clockDelay = 0
      return
    }
    if (clockPending && clockDelay <= delay) return
    clockTimer?.cancel?.()
    clockPending = true
    clockDelay = delay
    clockTimer = task.delay(delay, () => {
      clockPending = false
      clockTimer = null
      clockDelay = 0
      clock.Fire()
    })
  }
  const ops = actions(host, store)
  let batch: Batch | null = null

  const q = { scope: 0, cc: false, word: false, regex: false }
  const scopes = () => [tr('scope.all'), tr('scope.current'), tr('scope.none')]
  const redraw = () => changed.Fire()
  const drag = dragController(host, store, redraw, () => !!batch)
  const drawViewport = viewport(store, redraw, drag.scroll)
  let searchFolded: string[] = [],
    lastSearch = '',
    reveal = false
  let expanded: Record<string, number> = {},
    focus = 0,
    matches: Row[] = [],
    lastConfig: Record<string, string> = {}

  const drafts = new Map<string, { server: string | null; group: string; existing: Set<string> }>(),
    tabs = host.svc('Tabs')
  function trackDraft(s?: Session | null) {
    if (!drafts.size) return
    const list = tabs.List()
    for (const [id, pending] of drafts) {
      const tab = list.find((t) => t.id === id && t.server === pending.server)
      if (!tab) {
        drafts.delete(id)
        continue
      }
      if (!s || s.serverId !== pending.server || tab.sessionId !== s.id) continue
      drafts.delete(id)
      const p = store.get(),
        orders = { ...p.orders },
        key = s.serverId + ':' + s.id
      if (pending.existing.has(s.id)) continue
      const project = hasProject(s.projectId)
      const lists = project ? [s.serverId + ':project:' + s.projectId, 'recent'] : ['chats']
      const g = groups(decorate(host.snapshot(), p))
      for (const k of lists) {
        const order = s.serverId + ':' + k
        const cfg = isSessionGroup(k) ? p.config[k] : p.config.projects
        if (orders[order]) orders[order] = [key, ...orders[order].filter((x) => x !== key)]
        const rows = batchRows(g, k)
        const index = eligible(rows, cfg, system.Now(), false, false, orders[order]).findIndex(
          (x) => x.key === key,
        )
        if (!batch && index >= (expanded[k] || cfg.maxRows))
          expanded[k] = Math.ceil((index + 1) / cfg.maxRows) * cfg.maxRows
      }
      store.set({ orders })
    }
  }
  tabs.Changed?.Connect(() => {
    trackDraft(host.svc('Sessions').Routed())
    redraw()
  })
  host.svc('Sessions').RoutedChanged.Connect((s) => {
    if (!s) return
    trackDraft(s)
    const key = s.serverId + ':' + s.id
    const p = store.get(),
      flag = p.flags[key],
      project = s.serverId + ':project:' + s.projectId
    if (p.closedProjects.includes(project))
      store.set({ closedProjects: p.closedProjects.filter((k) => k !== project) })
    if (flag?.closed || flag?.unread) ops.flag(key, { closed: false, ...(flag.unread ? { unread: false } : {}) })
  })
  function clear() {
    q.scope = 0
    q.cc = q.word = q.regex = false
    focus = 0
    editor.SetText('')
    editor.Focus()
    redraw()
  }
  editor.Changed.Connect(() => {
    focus = 0
    redraw()
  })
  editor.KeyPressed.Connect((key) => {
    if (key === 'Escape') clear()
    else if (matches.length) {
      focus = (focus + (key === 'ArrowUp' ? -1 : 1) + matches.length) % matches.length
      reveal = true
      redraw()
    }
  })
  function render() {
    const snapshot = layout?.snapshot?.()
    const outerWidth = sidebarWidth(snapshot)
    const measuredWidth = Math.min(
      snapshot?.sidebarSections?.width ?? Infinity,
      outerWidth != null ? outerWidth - 32 : metrics.sidebarWidth != null ? metrics.sidebarWidth - 24 : Infinity,
    )
    const measuredHeight = sidebarHeight(snapshot)
    const availableHeight = measuredHeight ?? fallbackHeight(host, metrics)
    const p = store.get(),
      nodes: ListRow[] = []
    const append = (key: string, height: number, render: () => UiNode) => nodes.push({ key, height, render })
    if (batch && batch.server !== host.current()) {
      expanded = batch.before
      batch = null
    }
    const snap = decorate(host.snapshot(), p)
    const now = system.Now()
    function begin(key: string, name: string) {
      batch = { key, name, server: snap.server, selected: [], folded: [], before: expanded, busy: false }
      expanded = { ...expanded }
      redraw()
    }
    function exitBatch() {
      if (!batch || batch.busy) return
      expanded = batch.before
      batch = null
      redraw()
    }
    const batchKeys: UiFrameProps = {
      keys: ['Escape'],
      onKey: (e) => {
        if (e.keyName === 'Escape') exitBatch()
      },
    }
    const manualGroups = new Set(Object.keys(p.orders).map(orderGroup))
    for (const key of p.order) {
      const signature = JSON.stringify([host.current(), p.config[key], manualGroups.has(key)])
      if (lastConfig[key] === signature) continue
      lastConfig[key] = signature
      for (const limits of batch ? [expanded, batch.before] : [expanded]) {
        for (const id of Object.keys(limits)) {
          if (id === key || (key === 'projects' && id.includes(':project:'))) delete limits[id]
        }
      }
    }
    const searching = !batch && (!!editor.Text() || !!q.scope)
    const filter = searching ? JSON.stringify([editor.Text(), q]) : ''
    const reset = lastSearch !== filter
    if (reset) {
      searchFolded = []
      lastSearch = filter
      focus = 0
    }
    const result = searching ? search(snap, { ...q, text: editor.Text() }) : null
    const g = result ? groups({ ...snap, sessions: result.rows }) : groups(snap)
    if (result || !p.config.projects.showEmptyProjects) g.projects = g.projects.filter((x) => x.children.length)
    const seen = new Set(),
      indices: number[] = []
    matches = []
    const projects = ordered(g.projects, p.orders[snap.server ?? ''])
    // Header positions include all visible descendants, including collapsed/empty lists.
    let top = 0
    const sections: Target[] = [],
      projectRows: Target[] = [],
      projectTargets: Target[] = []
    const { insertion, lifted, preview, draggable } = drag.forView(snap.server, searching)
    const displayed: Row[] = []
    const scopeRows = batch ? batchRows(g, batch.key) : []
    const { batchMenu, toolbar } = batchControls(
      host,
      store,
      ops,
      redraw,
      exitBatch,
      () => batch,
      scopeRows,
      displayed,
    )
    if (snap.error) {
      append('error', 16, () => weak(snap.error))
      append('retry', 26, () => button(tr('action.retry'), host.refresh))
    } else if (snap.loading) append('loading', 16, () => weak(tr('sidebar.loading')))
    top = nodes.reduce((n, row) => n + row.height, 0)
    function header(key: string, name: string, rows: Row[] | ProjectRow[], project?: ProjectRow) {
      const closed = (searching ? searchFolded : (batch || p).folded).includes(key)
      const positions = project ? projectRows : sections
      const cfg = p.config[project ? 'projects' : (key as Group)]
      const totals = key === 'projects' ? counts(g.recent, rows.length) : counts(rows as Row[])
      const items = summaryItems(cfg, totals, project ? 'projectSummary' : 'headerSummary')
      const height = HEADER_HEIGHT
      positions.push({ id: key, center: top + height / 2 })
      if (project) projectTargets.push({ id: key, center: top + height / 2, project, header: true })
      top += height + ROW_GAP
      append(project && !batch ? 'menu-' + key : key, height + ROW_GAP, () =>
        renderHeader(key, name, project, closed, positions, items, height),
      )
      return !closed
    }
    function renderHeader(
      key: string,
      name: string,
      project: ProjectRow | undefined,
      closed: boolean,
      positions: Target[],
      items: SummaryItem[],
      height: number,
    ) {
      const fold = () => {
        if (searching) {
          searchFolded = toggle(searchFolded, key)
          redraw()
          return
        }
        if (!batch) return store.set({ folded: toggle(p.folded, key) })
        if (!batch.busy) {
          batch.folded = toggle(batch.folded, key)
          redraw()
        }
      }
      const actions = []
      if (!batch && !searching) {
        if (project || key === 'chats')
          actions.push(
            button(
              '＋',
              () => {
                const remember = (id?: string | null) => {
                  if (!id) return
                  drafts.set(id, {
                    server: snap.server,
                    group: key,
                    existing: new Set(snap.sessions.map((x) => x.id)),
                  })
                  if (closed) store.set({ folded: store.get().folded.filter((k) => k !== key) })
                  redraw()
                }
                if (project) remember(host.create(project))
                else task.spawn(async () => remember(await host.createChat()))
              },
              { help: tr('sidebar.newSession'), revealOnHover: true, w: 22 },
            ),
          )
        actions.push(
          button('☑', () => begin(key, name), {
            label: tr('batch.start', { name }),
            help: tr('batch.title'),
            focusReturn: 'batch-exit',
            revealOnHover: true,
            w: 22,
          }),
        )
        if (!project)
          actions.push(
            button('⚙', () => ops.quick(key as Group, 'options-' + key), {
              key: 'options-' + key,
              help: tr('group.settings'),
              w: 24,
            }),
          )
      }
      const group = project ? 'projects' : 'sections'
      const move: Move = (from, to, pos) => {
        if (project)
          store.set({
            orders: {
              ...p.orders,
              [snap.server ?? '']: reorder(
                projects.map((x) => x.key),
                from,
                to,
                pos,
              ),
            },
          })
        else store.set({ order: reorder(p.order, from as Group, to as Group, pos) })
      }
      const title = (
        <text truncate={true} shrink={!!project} minW={project ? 38 : 0} weight="semibold">
          {name}
        </text>
      )
      const buttons = actions.length * 27 + 2
      // Without a measurement let the native row clip to the actual space.
      // 项目行预留图标与最短名称；普通标题只扣除折叠箭头、间距和实际文案。
      const available = measuredWidth - buttons - (project ? 102 : 34 + textWidth(name, 14))
      const headerRow = (
        <row
          key={key}
          w="full"
          h={height}
          align="center"
          gap={5}
          pl={project ? 8 : 0}
          pr={2}
          radius={6}
          hoverGroup={true}
          hover="surface-hover"
          focusable={true}
          onPress={fold}
          help={project?.directory ?? undefined}
          fill={lifted(group, key) ? 'surface-selected' : undefined}
          {...draggable(group, positions, key, move)}
        >
          <text size={11} color="text-weak" w={12} shrink={false}>
            {closed ? '›' : '⌄'}
          </text>
          {project ? badge(ui, p, project) : null}
          {title}
          {available > 0
            ? inlineSummary(items, { shrink: !Number.isFinite(available), minW: 0 }, available)
            : null}
          <box grow={1} />
          {actions}
          {insertion(group, key)}
          {preview(group, key, name, height)}
        </row>
      )
      if (!project || batch) return headerRow
      return (
        <frame
          key={'menu-' + key}
          w="full"
          layout={true}
          raise={lifted(group, key)}
          onContextMenu={(e) => ops.projectMenu(e, project)}
        >
          {headerRow}
        </frame>
      )
    }
    function list(key: string, rows: Row[], project?: ProjectRow) {
      const cfg = p.config[project ? 'projects' : (key as Group)]
      const orderKey = snap.server + ':' + key
      const status = key === 'running' || key === 'unread'
      const sorted = eligible(rows, cfg, now, status, searching, p.orders[orderKey])
      const items = searching ? sorted : sorted.slice(0, expanded[key] || cfg.maxRows)
      const paged = !searching && sorted.length > cfg.maxRows
      const height = cfg.line && (cfg.created || cfg.updated) ? 40 : 26
      const pending =
        key === 'chats' && !batch && !searching
          ? (tabs.List?.() || [])
              .filter((t) => t.server === snap.server && !t.sessionId && drafts.get(t.id)?.group === 'chats')
              .reverse()
          : []
      for (const tab of pending)
        append('draft-' + tab.id, height + ROW_GAP, () => (
          <frame
            key={'chats-draft-' + tab.id}
            direction="row"
            w="full"
            h={height}
            pl={10}
            align="center"
            radius={6}
            selected={tab.active}
            hover="surface-hover"
            onPress={() => tabs.Focus(tab.id)}
          >
            <text truncate={true} grow={1}>
              {tab.title || tr('sidebar.newChat')}
            </text>
            {weak(tr('session.draft'))}
          </frame>
        ))
      top += pending.length * (height + ROW_GAP)
      const step = height + ROW_GAP,
        indent = project ? 26 : 10
      const positions = project ? projectTargets : []
      items.forEach((x, i) => positions.push({ id: x.key, center: top + i * step + height / 2, project }))
      top += items.length ? items.length * step : pending.length ? 0 : 16
      if (paged) top += pageHeight
      if (batch) displayed.push(...items)
      function renderRow(i: number) {
        const x = items[i],
          title = x.title || tr('session.new')
        const move: Move = (from, to, pos) => {
          const a = items.find((y) => y.key === from)
          const b = items.find((y) => y.key === to)
          if (!a || !b) return
          if (!!a.pin !== !!b.pin) return host.notify(tr('sort.pinnedHint'))
          const name = project ? 'projects' : key
          const manual = { ...cfg }
          if (rank(a, cfg) !== rank(b, cfg)) manual.priority = []
          const keys = eligible(rows, cfg, now, status, true, p.orders[orderKey]).map((y) => y.key)
          store.set({
            orders: { ...p.orders, [orderKey]: reorder(keys, from, to, pos) },
            config: { ...p.config, [name]: manual },
          })
        }
        const projectName = x.projectName || g.projects.find((y) => y.id === x.projectId)?.name || tr('scope.none')
        const { help, children } = sessionContent(
          host,
          ops,
          x,
          title,
          projectName,
          project ? 'projects' : key,
          cfg,
          now,
          searching,
          !!batch,
        )
        const press = () => {
          if (!batch) return ops.opened(x)
          if (!batch.busy) {
            batch.selected = toggle(batch.selected, x.key)
            redraw()
          }
        }
        const manual = !searching && !batch
        const wrapper: UiFrameProps = {
          key: key + '-' + x.key,
          w: 'full',
          cursor: lifted(orderKey, x.key) ? 'grabbing' : 'default',
          onPress: press,
          onContextMenu: batch ? batchMenu : (e) => ops.menu(e, x, sorted),
        }
        const content = manual ? ui.row : ui.frame
        const filled = (searching ? matches[focus]?.key === x.key : snap.active === x.id)
          ? 'surface-selected'
          : undefined
        const node = content(
          {
            w: 'full',
            h: height,
            py: 4,
            pl: indent,
            pr: 4,
            ...(manual ? draggable(orderKey, positions, x.key, move, x) : { ...wrapper, direction: 'row' }),
            gap: 4,
            align: 'center',
            radius: 6,
            focusable: true,
            hover: 'surface-hover',
            hoverGroup: true,
            fill: lifted(orderKey, x.key) ? 'surface-2' : filled,
            help,
            onPress: press,
          },
          [
            batch ? <checkbox text="" presentation={true} checked={batch.selected.includes(x.key)} /> : null,
            ...children,
            insertion(orderKey, x.key),
            preview(orderKey, x.key, title, height),
          ],
        )
        return manual ? (
          <frame {...wrapper} raise={lifted(orderKey, x.key)} layout={true}>
            {node}
          </frame>
        ) : (
          node
        )
      }
      items.forEach((x, i) => {
        if (searching && !seen.has(x.key)) {
          seen.add(x.key)
          indices.push(nodes.length)
          matches.push(x)
        }
        nodes.push({ key: key + '-' + x.key, height: step, render: () => renderRow(i) })
      })
      if (!items.length && !pending.length && !searching)
        append(key + '-empty', 16, () => weak(tr('project.noSessions')))
      if (paged)
        append(key + '-more', pageHeight, () =>
          loadRow(
            items.length,
            sorted.length,
            cfg.maxRows,
            (n) => {
              if (!batch?.busy) {
                expanded[key] = n
                redraw()
              }
            },
            indent,
            !!batch?.busy,
          ),
        )
    }
    const bar = batch
      ? null
      : searchBar(
          editor,
          q,
          searching,
          clear,
          () => {
            if (matches[focus]) ops.opened(matches[focus])
          },
          () => {
            focus = 0
            redraw()
          },
        )
    if (batch) {
      const k = batch.key
      if (k === 'projects') {
        if (header(k, labels[k], projects)) {
          for (const project of projects)
            if (header(project.key, project.name, project.children, project))
              list(project.key, project.children, project)
        }
      } else if (isSessionGroup(k)) {
        if (header(k, labels[k], g[k])) list(k, g[k])
      } else {
        const project = projects.find((x) => x.key === k)
        if (project && header(k, project.name, project.children, project)) list(k, project.children, project)
      }
    } else {
      if (result)
        append('search-summary', 18, () => weak(result.error || scopes()[q.scope] + ' · ' + result.rows.length))
      for (const key of p.order) {
        if (p.hidden.includes(key) || !header(key, labels[key], g[key])) continue
        if (key === 'projects') {
          for (const project of projects)
            if (header(project.key, project.name, project.children, project))
              list(project.key, project.children, project)
        } else list(key, g[key])
      }
    }
    if (focus >= matches.length) focus = 0
    const target = reset ? 0 : reveal ? indices[focus] : undefined
    reveal = false
    scheduleClock(nextClockDelay(snap.sessions, Object.values(p.config), now))
    return drawViewport(
      nodes,
      batch ? toolbar(batch) : bar,
      batch ? BATCH_HEIGHT : TOOLBAR_HEIGHT,
      availableHeight,
      changed.Version() + ':' + editor.Version() + ':' + clock.Version(),
      filter,
      target,
      batch ? { ...batchKeys, onContextMenu: batchMenu } : null,
    )
  }
  ctx.AddSlot({
    id: 'project-groups-sidebar',
    at: 'sidebar.section',
    render: (view) =>
      view.Memo('groups', changed.Version() + ':' + editor.Version() + ':' + clock.Version(), render),
  })
}
export { registerSidebar }
