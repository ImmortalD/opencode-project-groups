import { sidebarClock, visibleClockDelay } from './clock'
import { draftTracker } from './drafts'
import { GROUP, STATUS } from '../constants/groups'
import { SCOPE } from '../constants/options'
import { reorder } from '../core/ordering'
import { listCache } from './list-cache'
import { SECTION_INSET, RESIZE_HANDLE } from '../navigation/constants'
import { sessionKey, projectKey } from '../core/keys'
import { paginationTracker } from './pagination'
import { tr } from '../i18n/index'
import { batchControls, batchRows, isSessionGroup, type Batch } from './batch-menu'
import { sessionList } from './session-list'
import { sessionRow } from './session-row'
import { searchBar } from './search-bar'
import { TOOLBAR_HEIGHT, BATCH_HEIGHT, HEADER_HEIGHT, ROW_GAP } from '../constants/metrics'
import type { Host, Store, Group, Row, ProjectRow, WindowMetrics, LayoutObserver, ListRow } from '../types/types'
import { labels } from '../core/groups'
import { indicator, summaryItems, loadRow, pageHeight } from '../components/display'
import { groupHeader } from './group-header'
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
  const { clock, scheduleClock } = sidebarClock(ctx)
  const ops = actions(host, store)
  let batch: Batch | null = null

  const q = { scope: SCOPE.ALL, cc: false, word: false, regex: false }
  const scopes = () => [tr('scope.all'), tr('scope.current'), tr('scope.none')]
  // 滚动、搜索和拖动只影响侧栏。旧宿主测量宽度变化时仍需通知导航。
  const interaction = ctx.CreateSignal()
  const redraw = () => interaction.Fire()
  const version = () => [changed.Version(), interaction.Version(), editor.Version(), clock.Version()].join(':')
  const drag = dragController(host, store, redraw, () => !!batch)
  const drawViewport = viewport(
    store,
    redraw,
    drag.scroll,
    layout
      ? undefined
      : (width) => {
          if (metrics.sectionWidth === width) return
          metrics.sectionWidth = width
          changed.Fire()
        },
  )
  let searchFolded: string[] = [],
    lastSearch = '',
    reveal = false
  let expanded: Record<string, number> = {},
    focus = 0,
    matches: Row[] = []
  const syncPagination = paginationTracker()
  const presentation = listCache()

  const { drafts, tabs, trackDraft } = draftTracker(host, store, (key, index, size) => {
    if (!batch && index >= (expanded[key] || size)) expanded[key] = Math.ceil((index + 1) / size) * size
  })
  tabs.Changed?.Connect(() => {
    trackDraft(host.svc('Sessions').Routed())
    redraw()
  })
  host.svc('Sessions').RoutedChanged.Connect((s) => {
    if (!s) return
    trackDraft(s)
    const key = sessionKey(s.serverId, s.id)
    const p = store.get(),
      flag = p.flags[key],
      project = projectKey(s.serverId, s.projectId)
    if (p.closedProjects.includes(project))
      store.set({ closedProjects: p.closedProjects.filter((k) => k !== project) })
    if (flag?.closed || flag?.unread) ops.flag(key, { closed: false, ...(flag.unread ? { unread: false } : {}) })
  })
  function clear() {
    q.scope = SCOPE.ALL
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
    // 将三种宽度来源换算到同一坐标系。旧测量不含拖动手柄，内部测量已扣除两侧边距。
    const outer = outerWidth ?? (metrics.sidebarWidth == null ? undefined : metrics.sidebarWidth + RESIZE_HANDLE)
    const section =
      outerWidth == null && metrics.sectionWidth != null
        ? metrics.sectionWidth
        : (outer ?? Infinity) - 2 * SECTION_INSET
    const measuredWidth = Math.min(snapshot?.sidebarSections?.width ?? Infinity, section - 10)
    const measuredHeight = sidebarHeight(snapshot)
    const availableHeight = measuredHeight ?? fallbackHeight(host, metrics)
    const p = store.get(),
      nodes: ListRow[] = []
    const append = (key: string, height: number, render: () => UiNode) => nodes.push({ key, height, render })
    if (batch && batch.server !== host.current()) {
      expanded = batch.before
      batch = null
    }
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
    syncPagination(p, host.current(), expanded, batch?.before)
    const searching = !batch && (!!editor.Text() || q.scope !== SCOPE.ALL)
    const filter = searching ? JSON.stringify([editor.Text(), q, host.svc('I18n').Locale().tag]) : ''
    const reset = lastSearch !== filter
    if (reset) {
      searchFolded = []
      lastSearch = filter
      focus = 0
    }
    const cache = presentation(host.snapshot(true), p, filter, searching ? { ...q, text: editor.Text() } : null, now)
    const { snap, result, g, projects } = cache
    const seen = new Set(),
      indices: number[] = []
    matches = []
    // 拖动命中位置按当前展开状态逐行累计，空列表和分页行也占高度。
    let top = 0
    const sections: Target[] = [],
      projectRows: Target[] = [],
      projectTargets: Target[] = []
    const dragView = drag.forView(snap.server, searching)
    const { insertion, lifted, preview, draggable } = dragView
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
    function header(group: Group, rows: Row[], project?: ProjectRow) {
      const key = project?.key ?? group
      const name = project?.name ?? labels[group]
      const closed = (searching ? searchFolded : (batch || p).folded).includes(key)
      const positions = project ? projectRows : sections
      const cfg = p.config[group]
      // 项目标题统计全部项目会话；空项目没有会话，需要单独传入实际项目数。
      const totals = cache.totals(rows, key === GROUP.PROJECTS ? projects.length : undefined)
      const items = summaryItems(cfg, totals, project ? 'projectSummary' : 'headerSummary')
      const height = HEADER_HEIGHT
      positions.push({ id: key, center: top + height / 2 })
      if (project) projectTargets.push({ id: key, center: top + height / 2, project, header: true })
      top += height + ROW_GAP
      append(project && !batch ? 'menu-' + key : key, height + ROW_GAP, () =>
        renderHeader(group, key, name, project, closed, positions, items, height),
      )
      return !closed
    }
    function renderHeader(
      section: Group,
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
        if (project || key === GROUP.CHATS)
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
            button('⚙', () => ops.quick(section, 'options-' + key), {
              key: 'options-' + key,
              help: tr('group.settings'),
              w: 24,
            }),
          )
      }
      const group = project ? GROUP.PROJECTS : 'sections'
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
      const headerRow = groupHeader({
        key,
        name,
        project,
        closed,
        actions,
        items,
        fold,
        preferences: p,
        width: measuredWidth,
        lifted: lifted(group, key),
        drag: draggable(group, positions, key, move),
        insertion: insertion(group, key),
        preview: preview(group, key, name, height),
      })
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
    const rowContext = {
      animateRunning: p.animateRunning,
      host,
      ops,
      drag: dragView,
      batchMenu,
      batch: () => batch,
      redraw,
      now,
      searching,
      // 搜索焦点指向去重后的会话，项目组和最近组可能同时显示它。
      selected: (row: Row) => (searching ? matches[focus]?.key === row.key : snap.active === row.id),
    }
    function list(group: Group, rows: Row[], project?: ProjectRow) {
      const key = project?.key ?? group
      const model = sessionList(host, store, {
        group,
        key,
        server: snap.server,
        rows,
        now,
        searching,
        limit: expanded[key],
        cache,
      })
      const { config: cfg, sorted, items, height, indent, paged } = model
      const pending =
        key === GROUP.CHATS && !batch && !searching
          ? (tabs.List?.() || [])
              .filter((t) => t.server === snap.server && !t.sessionId && drafts.get(t.id)?.group === GROUP.CHATS)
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
            {tab.active && host.input.draftActive() ? (
              <row
                key="draft-input"
                help={tr('status.input')}
                label={tr('status.input')}
                align="center"
                shrink={false}
              >
                {indicator(STATUS.INPUT, p.config.chats.headerSummaryDotColors.input)}
              </row>
            ) : null}
            {weak(tr('session.draft'))}
          </frame>
        ))
      top += pending.length * (height + ROW_GAP)
      const step = height + ROW_GAP
      const positions = project ? projectTargets : []
      items.forEach((x, i) => positions.push({ id: x.key, center: top + i * step + height / 2, project }))
      top += items.length ? items.length * step : pending.length ? 0 : 16
      if (paged) top += pageHeight
      if (batch) displayed.push(...items)
      items.forEach((x) => {
        if (searching && !seen.has(x.key)) {
          seen.add(x.key)
          indices.push(nodes.length)
          matches.push(x)
        }
        nodes.push({
          key: key + '-' + x.key,
          height: step,
          clock: { session: x, config: cfg, group },
          render: () => sessionRow(rowContext, model, positions, x),
        })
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
    // 普通模式与批量模式共享标题、折叠和列表高度计算，只改变展示范围。
    function renderProject(project: ProjectRow) {
      if (header(GROUP.PROJECTS, project.children, project)) list(GROUP.PROJECTS, project.children, project)
    }
    function renderGroup(key: Group) {
      if (key === GROUP.PROJECTS) {
        if (header(key, g.recent)) projects.forEach(renderProject)
      } else if (header(key, g[key])) list(key, g[key])
    }
    if (batch) {
      const key = batch.key
      if (isSessionGroup(key) || key === GROUP.PROJECTS) renderGroup(key)
      else {
        const project = projects.find((x) => x.key === key)
        if (project) renderProject(project)
      }
    } else {
      if (result)
        append('search-summary', 18, () => weak(result.error || scopes()[q.scope] + ' · ' + result.rows.length))
      for (const key of p.order) if (!p.hidden.includes(key)) renderGroup(key)
    }
    if (focus >= matches.length) focus = 0
    const target = reset ? 0 : reveal ? indices[focus] : undefined
    reveal = false
    const content = drawViewport(
      nodes,
      batch ? toolbar(batch) : bar,
      batch ? BATCH_HEIGHT : TOOLBAR_HEIGHT,
      availableHeight,
      version(),
      filter,
      target,
      batch ? { ...batchKeys, onContextMenu: batchMenu } : null,
    )
    // drawViewport 会校正滚动位置和可用高度；使用本次布局结果安排下一次刷新。
    const textDelay = visibleClockDelay(nodes, drag.scroll.offset, drag.scroll.height, now)
    const delay = Math.min(textDelay ?? Infinity, (cache.expiry.at - now) / 1000)
    scheduleClock(Number.isFinite(delay) ? delay : null, now)
    return content
  }
  ctx.AddSlot({
    id: 'project-groups-sidebar',
    at: 'sidebar.section',
    render: (view) => view.Memo('groups', version(), render),
  })
}
export { registerSidebar }
