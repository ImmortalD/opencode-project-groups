import { sidebarClock, visibleClockDelay } from './clock'
import { draftTracker } from './drafts'
import { GROUP } from '../constants/groups'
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
import { HEADER_HEIGHT, ROW_GAP } from '../constants/metrics'
import type { Host, Store, Group, Row, ProjectRow, WindowMetrics, LayoutObserver, ListRow } from '../types/types'
import { labels } from '../core/groups'
import { summaryItems, loadRow, pageHeight } from '../components/display'
import { groupHeader } from './group-header'
import { dragController, type Move, type Target } from './drag'
import type { SummaryItem } from '../components/display'
import { button, weak, toggle } from '../components/controls'
import { actions } from '../services/actions'
import { viewport } from './viewport'
import { sidebarWidth, sidebarHeight } from '../navigation/geometry'

// Without measured section bounds, reserve 178 logical pixels for
// the native shortcuts and outer margins above and below the list.
const estimatedHeight = (windowHeight: number) => Math.max(80, Math.round(windowHeight) - 178)

// Prefer the overlay's logical height. A parent window can report
// physical pixels, so account for display scaling before applying
// the same estimate.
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

// Keep interaction state inside the window registration. A second
// window can share persisted preferences while maintaining its own
// query, scroll position and selection.
function registerSidebar(
  ctx: WindowContext,
  desktop: Host,
  changed: ScriptSignal,
  store: Store,
  layout: LayoutObserver,
  metrics: WindowMetrics,
) {
  // After sending, reveal only the page containing the new session. A
  // batch owns its own limits and must not be expanded by an
  // unrelated tab event.
  const tracker = draftTracker(desktop, store, (key, index, size) => {
    if (!batch && index >= (expanded[key] || size)) expanded[key] = Math.ceil((index + 1) / size) * size
  })
  // Pass the draft-aware snapshot to sidebar commands as well as
  // rendering. Both must resolve the same temporary rows when a menu opens.
  const host = { ...desktop, snapshot: tracker.snapshot }
  const editor = ctx.CreateEditor(),
    system = host.svc('System')
  const { clock, scheduleClock } = sidebarClock(ctx)
  const ops = actions(host, store)
  let batch: Batch | null = null

  const q = { scope: SCOPE.ALL, cc: false, word: false, regex: false }

  // Read editor text on demand. Batch confirmation can happen several
  // keystrokes after the render that created its menu.
  function currentQuery() {
    const text = editor.Text()
    return text || q.scope !== SCOPE.ALL ? { ...q, text } : null
  }
  const scopes = () => [tr('scope.all'), tr('scope.current'), tr('scope.none')]
  // Scroll, search and dragging change only the sidebar. A measured
  // width change on an older host still needs to notify navigation
  // through the shared signal.
  const interaction = ctx.CreateSignal()
  const redraw = () => interaction.Fire()
  const version = () => [changed.Version(), interaction.Version(), editor.Version(), clock.Version()].join(':')
  const drag = dragController(host, store, redraw, () => !!batch)
  // Supply the width probe only to hosts without layout bounds. An
  // unchanged measurement must not start another layout cycle.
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
  let previousActive: string | null | undefined

  // Desktop can publish the tab change and the route change in either
  // order. Let both signals advance the same draft tracker.
  const { tabs, trackDraft } = tracker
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
    // Opening a session through native tabs also brings its project
    // back into view. Clear the local closed and unread overrides while
    // preserving unrelated flags.
    if (p.closedProjects.includes(project))
      store.set({ closedProjects: p.closedProjects.filter((k) => k !== project) })
    if (flag?.closed || flag?.unread) ops.flag(key, { closed: false, ...(flag.unread ? { unread: false } : {}) })
  })

  // Clearing search resets every matching option together. Keep the
  // editor focused so the next query can start without another click.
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
  // During batch selection Escape belongs to the batch toolbar.
  // Outside it, arrow keys cycle through unique matches while focus
  // stays in the editor.
  editor.KeyPressed.Connect((key) => {
    if (batch) return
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
    // Convert all three width sources to section coordinates. The
    // legacy estimate excludes the resize handle, while the internal
    // probe already excludes both margins.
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
    // A selection belongs to a specific server. Drop it before building
    // rows for another server even if both expose identical project IDs.
    if (batch && batch.server !== host.current()) {
      expanded = batch.before
      batch = null
    }
    const now = system.Now()

    // Save the browsing limits by reference and edit a separate copy
    // while selecting. The search editor stays shared so exiting keeps
    // the latest query.
    function begin(key: string, name: string) {
      batch = { key, name, server: snap.server, currentQuery, selected: [], folded: [], before: expanded, busy: false }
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
    // Synchronize both sets of page limits before applying the next
    // search. Locale matters because a session with no title uses a
    // translated fallback.
    const query = currentQuery()
    const searching = !!query
    const filter = query ? JSON.stringify([query, host.svc('I18n').Locale().tag]) : ''
    const reset = lastSearch !== filter
    if (reset) {
      searchFolded = []
      lastSearch = filter
      focus = 0
    }
    const cache = presentation(host.snapshot(true), p, filter, query, now)
    const { snap, result, g, projects } = cache
    // Track activation only during ordinary browsing. A draft opened
    // during a search still needs to be revealed when the full list
    // becomes visible again.
    const revealDraft = !batch && !searching && snap.active && snap.active !== previousActive &&
      snap.sessions.some((row) => row.id === snap.active && row.draftTab) ? snap.active : undefined
    if (!batch && !searching) previousActive = snap.active
    const seen = new Set(),
      indices: number[] = []
    matches = []
    // Accumulate drag positions in the same order as virtual rows.
    // Empty lists and pagination controls contribute height even though
    // they cannot be dragged.
    let top = 0
    const sections: Target[] = [],
      projectRows: Target[] = [],
      projectTargets: Target[] = []
    const dragView = drag.forView(snap.server, searching)
    const { insertion, lifted, preview, draggable } = dragView
    // The complete scope validates existing checks. The displayed
    // subset is populated as expanded lists are built and determines
    // what Select All can reach.
    const displayed: Row[] = []
    const scopeRows = batch ? batchRows(g, batch.key) : []
    if (batch && reset) {
      batch.folded = []
      // Narrowing a search removes checks outside the results. Clearing
      // the query later must never silently reselect those sessions.
      const matching = new Set(scopeRows.map((row) => row.key))
      batch.selected = batch.selected.filter((key) => matching.has(key))
    }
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

    // Register header geometry before deciding whether to visit its
    // children. A folded project must remain a reachable drop destination.
    function header(group: Group, rows: Row[], project?: ProjectRow) {
      const key = project?.key ?? group
      const name = project?.name ?? labels[group]
      const closed = (batch?.folded ?? (searching ? searchFolded : p.folded)).includes(key)
      const positions = project ? projectRows : sections
      const cfg = p.config[group]
      // The Projects header summarizes all project sessions. Pass the
      // actual project count separately because empty projects contribute
      // no session rows.
      const totals = cache.totals(rows, key === GROUP.PROJECTS ? projects.length : undefined)
      const items = summaryItems(cfg, totals, project ? 'projectSummary' : 'headerSummary')
      const height = HEADER_HEIGHT
      positions.push({ id: key, center: top + height / 2 })
      if (project) projectTargets.push({ id: key, center: top + height / 2, project, header: true })
      top += height + ROW_GAP
      append(project && !batch ? 'menu-' + key : key, height + ROW_GAP, () =>
        renderHeader(group, key, name, project, closed, positions, items, height, rows.length > 0),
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
      hasRows: boolean,
    ) {
      // Keep three independent fold sets. Only normal browsing writes to
      // preferences; temporary searches and selection must leave the
      // saved layout untouched.
      const fold = () => {
        if (searching && !batch) {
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
      if (!batch) {
        if (!searching && (project || key === GROUP.CHATS))
          actions.push(
            button(
              '＋',
              () => {
                // Wait for a real tab ID before opening the group. Both project
                // creation and asynchronous scratch creation can fail without
                // creating a draft.
                const remember = (id?: string | null) => {
                  if (!id) return
                  tracker.remember(id, cache.source, project?.id)
                  if (closed) store.set({ folded: store.get().folded.filter((k) => k !== key) })
                  redraw()
                }
                if (project) remember(host.create(project))
                else task.spawn(async () => remember(await host.createChat()))
              },
              { help: tr('sidebar.newSession'), revealOnHover: true, w: 22 },
            ),
          )
        // A matching header remains a valid batch entry during search.
        // Creation and configuration controls stay unavailable until
        // ordinary browsing resumes.
        if (!searching || hasRows) actions.push(
          button('☑', () => begin(key, name), {
            label: tr('batch.start', { name }),
            help: tr('batch.title'),
            focusReturn: 'batch-toolbar',
            revealOnHover: true,
            w: 22,
          }),
        )
        if (!project && !searching)
          actions.push(
            button('⚙', () => ops.quick(section, 'options-' + key), {
              key: 'options-' + key,
              help: tr('group.settings'),
              w: 24,
            }),
          )
      }
      const group = project ? GROUP.PROJECTS : 'sections'
      // Project order is stored per server. Reordering a top-level group
      // changes the shared group order without touching any session list.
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
      // Keyboard focus follows a unique session. Its matching rows in
      // Projects and Recent can both show the same highlight.
      selected: (row: Row) => (searching && !batch ? matches[focus]?.key === row.key : snap.active === row.id),
    }

    // Describe each list before mounting its rows. Virtualization still
    // needs the full height, search indices and drag geometry of rows
    // outside the viewport.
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
        revealDraft,
        cache,
      })
      const { config: cfg, sorted, items, height, indent, paged } = model
      if (revealDraft && items.length > (expanded[key] || cfg.maxRows)) expanded[key] = items.length
      const step = height + ROW_GAP
      // Share target positions across project lists to support
      // cross-project moves. Ordinary groups get isolated arrays to
      // prevent accidental cross-group drops.
      const positions = project ? projectTargets : []
      items.forEach((x, i) => positions.push({ id: x.key, center: top + i * step + height / 2, project }))
      top += items.length ? items.length * step : 16
      if (paged) top += pageHeight
      if (batch) displayed.push(...items)
      items.forEach((x) => {
        // Store the first virtual row index for each matching session.
        // Arrow navigation then visits each result once and can scroll
        // directly to its first appearance.
        if (searching && !batch && !seen.has(x.key)) {
          seen.add(x.key)
          indices.push(nodes.length)
          matches.push(x)
        }
        nodes.push({
          key: key + '-' + (x.draftTab ? x.id : x.key),
          height: step,
          clock: { session: x, config: cfg, group },
          render: () => sessionRow(rowContext, model, positions, x),
        })
      })
      if (!items.length && !searching)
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
    const bar = searchBar(editor, q, searching, clear, () => {
      if (!batch && matches[focus]) ops.opened(matches[focus])
    }, redraw)
    // Normal and batch views use the same header, folding and height
    // calculations. Limit which groups are visited instead of building
    // a separate layout.
    function renderProject(project: ProjectRow) {
      if (header(GROUP.PROJECTS, project.children, project)) list(GROUP.PROJECTS, project.children, project)
    }
    function renderGroup(key: Group) {
      if (key === GROUP.PROJECTS) {
        if (header(key, g.recent)) projects.forEach(renderProject)
      } else if (header(key, g[key])) list(key, g[key])
    }
    // Count matching sessions before pagination or folding. In a batch
    // the label and count must describe the selected scope rather than
    // the entire search.
    if (result) {
      const scope = batch?.name ?? scopes()[q.scope]
      const count = batch ? scopeRows.length : result.rows.length
      append('search-summary', 18, () => weak(result.error || scope + ' · ' + count))
    }
    if (batch) {
      const key = batch.key
      if (isSessionGroup(key) || key === GROUP.PROJECTS) renderGroup(key)
      else {
        const project = projects.find((x) => x.key === key)
        if (project) renderProject(project)
      }
    } else {
      for (const key of p.order) if (!p.hidden.includes(key)) renderGroup(key)
    }
    // A new query starts at the top. Keyboard navigation requests a
    // one-shot scroll so later clock redraws do not pull the user back
    // to the focused result.
    if (!batch && focus >= matches.length) focus = 0
    const target = reset ? 0 : reveal ? indices[focus] : undefined
    reveal = false
    const content = drawViewport(
      nodes,
      bar,
      batch ? toolbar(batch) : null,
      availableHeight,
      version(),
      filter,
      target,
      batch ? { ...batchKeys, onContextMenu: batchMenu } : null,
    )
    // The viewport corrects offsets and usable height during layout.
    // Schedule the next tick using those corrected values and the
    // earliest date filter expiry.
    const textDelay = visibleClockDelay(nodes, drag.scroll.offset, drag.scroll.height, now)
    const delay = Math.min(textDelay ?? Infinity, (cache.expiry.at - now) / 1000)
    scheduleClock(Number.isFinite(delay) ? delay : null, now)
    return content
  }
  ctx.AddSlot({
    id: 'session-manager-sidebar',
    at: 'sidebar.section',
    render: (view) => view.Memo('groups', version(), render),
  })
}
export { registerSidebar }
