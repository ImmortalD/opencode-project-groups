import { sessionKey } from '../core/keys'
import { questions, questionHistory, PREVIEW_CHARS, type Question } from './history'
import { tr } from '../i18n/index'
import type { Host, Store, LayoutObserver, WindowMetrics } from '../types/types'
import { fallbackPosition } from './fallback'
import { railBounds } from './geometry'
import { LEGACY_RAIL_INSETS, RAIL_SCALES, RAIL_WIDTH } from './constants'
import { PREVIEW } from '../constants/options'
import { questionPanel } from './question-panel'

// Wait for a quiet interval between native paging and scroll events.
const JUMP_SETTLE_SECONDS = 0.45

// Start with the complete question history, then overlay richer
// live turns by user message ID. Either source can arrive first
// when a session opens.
function mergeQuestions(base: Question[] | undefined, live: Question[]) {
  if (!base?.length) return live
  const rows = base.map((r) => ({ ...r }))
  const index = new Map(rows.map((r) => [r.id, r]))
  for (const r of live) {
    const cur = index.get(r.id)
    // A partially loaded turn may have no answer text yet. Replace only
    // populated fields so loading a new slice cannot erase a useful preview.
    if (cur) {
      if (r.ids.length) cur.ids = r.ids.slice()
      if (r.question) cur.question = r.question
      if (r.timestamp) cur.timestamp = r.timestamp
      if (r.answer) cur.answer = r.answer
    } else {
      rows.push({ ...r })
      index.set(r.id, rows[rows.length - 1])
    }
  }
  return rows
}

// Register the rail as a window overlay. Its geometry follows the
// host layout while its data comes from the routed session and timeline.
function registerNavigation(
  ctx: WindowContext,
  host: Host,
  store: Store,
  measure: LayoutObserver,
  changed: ScriptSignal,
  metrics: WindowMetrics,
) {
  const timeline = host.svc('Timeline'),
    sessions = host.svc('Sessions'),
    server = host.svc('Server')
  const version = ctx.CreateSignal()
  const layout = host.svc('Layout')

  let hover: number | null = null,
    refreshRoute = true,
    timelinePending = false
  const redraw = () => version.Fire()
  const panel = questionPanel(ctx, redraw)
  // Hover, highlighting and geometry changes leave the question text
  // intact. Cache the merged list only for the current session.
  let merged: { key: string; rows: Question[] } | undefined
  function refreshQuestions() {
    merged = undefined
    redraw()
  }
  const { histories, loading, loadHistory } = questionHistory(server, refreshQuestions)
  const fallback = measure ? null : fallbackPosition(layout, metrics, redraw, changed)
  // Streaming can emit many timeline changes per response. Batch
  // content refreshes while allowing active-message changes to move
  // the highlight immediately.
  timeline.Changed.Connect(() => {
    if (timelinePending) return
    timelinePending = true
    task.delay(0.15, () => {
      timelinePending = false
      refreshQuestions()
    })
  })
  // ActiveMessage describes the top of the viewport. Near the end that
  // can remain the previous answer even after a successful jump. Keep the
  // clicked ID until the viewport moves again after the jump settles.
  let selection: { id: string; anchor?: string | null; settled: boolean } | undefined
  let generation = 0
  function settle() {
    const token = ++generation
    task.delay(JUMP_SETTLE_SECONDS, () => {
      if (!selection || token !== generation) return
      selection.anchor = timeline.ActiveMessage()
      selection.settled = true
    })
  }
  timeline.ActiveMessageChanged.Connect(() => {
    if (selection?.settled) {
      const anchor = timeline.ActiveMessage()
      if (anchor && anchor !== selection.anchor) selection = undefined
    } else if (selection) settle()
    redraw()
  })
  // Hover indices belong to the previous conversation. Invalidate the
  // merge and request fresh history even when returning to a
  // previously visited session.
  sessions.RoutedChanged.Connect(() => {
    panel.routeChanged()
    selection = undefined
    hover = null
    refreshRoute = true
    refreshQuestions()
  })
  host.svc('Store').Value('preferences', {}).Changed.Connect(redraw)

  function render(view: View, props: WindowOverlaySlotProps) {
    // Read both signal versions before any early return. A hidden rail
    // must still receive the update that makes it visible on a later route.
    const settingsVersion = changed.Version()
    const redrawVersion = version.Version()
    const windowHeight = Number(props?.height)
    // The overlay can provide a window height before older hosts expose
    // sidebar geometry. Notify the sidebar after this render to avoid
    // re-entering layout.
    if (Number.isFinite(windowHeight) && windowHeight > 0 && metrics.height !== windowHeight) {
      metrics.height = windowHeight
      task.delay(0, () => changed.Fire())
    }
    const route = host.svc('App')?.Route?.()
    if (route && route.kind !== 'session') return null
    if (layout.Narrow?.()) return null
    const routed = sessions.Routed(),
      cfg = store.get().nav
    if (!routed || !cfg.show) return null
    const s = routed
    // The optional review pane occupies part of the overlay. Its
    // reported width only reduces the chat area while the pane is open.
    const sideOpen = layout.RegionOpen?.(s.id)
    let rawSide = 0
    try {
      rawSide = Number(layout.SideWidth?.()) || 0
    } catch {}
    const side = sideOpen ? rawSide : 0
    const hostWidth = props.width ?? 0
    const width = hostWidth - side,
      height = props.height ?? (measure ? 0 : 640)
    // Leave enough horizontal space for the largest highlighted bar. A
    // measured gutter can reduce this width when message content starts
    // closer to the sidebar.
    const preferredWidth = Math.max(RAIL_WIDTH, Math.ceil(cfg.length * RAIL_SCALES[0]) + 18)
    const snapshot = measure?.snapshot?.()
    let bounds = snapshot ? railBounds(snapshot, width, height, preferredWidth, cfg.distance) : null
    if (!bounds && fallback) {
      const left = fallback(
        sessionKey(s.serverId, s.id),
        hostWidth,
        rawSide,
        !!sideOpen,
        cfg.distance,
        preferredWidth,
      )
      if (left == null) return null
      // Typing or attaching a file does not imply a half-height composer.
      // Keep the legacy insets stable so long conversations do not
      // suddenly switch to paging.
      bounds = { left, width: preferredWidth, ...LEGACY_RAIL_INSETS }
    }
    if (!bounds) return null
    const { left, top, bottom } = bounds
    const railWidth = bounds.width ?? preferredWidth
    const barWidth = Math.min(railWidth, Math.ceil(cfg.length * RAIL_SCALES[0]) + 8)
    const boxHeight = height - top - bottom
    // A paged rail needs room for a question and both navigation
    // arrows. Suppress it when the remaining height cannot fit those targets.
    if (boxHeight < 3 * (cfg.gap + 4)) return null
    const active = timeline.ActiveMessage()
    // Include both position and content inputs in the native memo key.
    // The active message can change while the question list and layout
    // remain identical.
    const key = [
      s.serverId,
      s.id,
      s.busy,
      settingsVersion,
      redrawVersion,
      panel.editorVersion(),
      width,
      height,
      left,
      top,
      bottom,
      active,
      barWidth,
      railWidth,
      cfg.gap,
      cfg.preview,
      cfg.distance,
    ].join(':')
    return view.Memo('rail', key, () => {
      // A cached history gives an immediate rail when revisiting a
      // session. Request a refresh in the background to pick up questions
      // added since the last visit.
      const hkey = sessionKey(s.serverId, s.id)
      const base = histories.get(hkey)
      if (refreshRoute && !loading.has(hkey)) {
        refreshRoute = false
        loadHistory(s, !!base)
      } else if (base === undefined) loadHistory(s, false)
      if (merged?.key !== hkey)
        merged = { key: hkey, rows: mergeQuestions(base, questions(timeline.Turns(s.id))) }
      const rows = merged.rows
      if (!rows.length) return null
      // An active reply selects its parent question. If the timeline has
      // no matching anchor, start at the newest question until it reports one.
      const selected = selection ? rows.findIndex(r => r.id === selection?.id) : -1
      const index = selected >= 0 ? selected : rows.findIndex((r) => r.ids.includes(active ?? ''))
      const current = index < 0 ? rows.length - 1 : index
      const center = hover == null ? current : hover
      // Prefer the configured spacing. Compress only while every bar
      // retains a usable hit area; otherwise reserve two slots for
      // navigation between sections.
      const preferred = cfg.gap + 4
      let step = preferred,
        capacity = Math.max(1, Math.floor(boxHeight / preferred))
      if (rows.length * preferred <= boxHeight) {
        capacity = rows.length
      } else {
        const fit = Math.floor(boxHeight / rows.length)
        if (fit >= 9) {
          step = fit
          capacity = rows.length
        } else capacity = Math.max(1, Math.floor(boxHeight / preferred) - 2)
      }
      // Center the visible slice on the current question and clamp both
      // ends. Hover changes the emphasis without moving the slice
      // under the pointer.
      const first = Math.max(0, Math.min(current - Math.floor(capacity / 2), Math.max(0, rows.length - capacity)))

      // Overlay callbacks can outlive their original route. Check both
      // server and session before changing hover state or scrolling the timeline.
      function isCurrent() {
        const live = sessions.Routed()
        return !!live && live.id === s.id && live.serverId === s.serverId && host.current() === s.serverId
      }
      // Always count the merged conversation, including rows outside
      // the visible rail page and rows excluded by panel search.
      function describe(i: number) {
        const r = rows[i]
        const time = r.timestamp ? host.svc('I18n').Date(r.timestamp, 'dateTime') : ''
        const index = cfg.total ? `${i + 1}/${rows.length}` : i + 1
        const label = tr('nav.question', { index, time })
        const preview = [label, r.question.slice(0, PREVIEW_CHARS)]
        if (cfg.preview === PREVIEW.ANSWER) {
          if (s.busy && i === rows.length - 1) preview.push(tr('nav.responding'))
          else if (r.answer) preview.push(r.answer)
        }
        return { label, help: cfg.preview === PREVIEW.OFF ? undefined : preview.join('\n') }
      }
      function bar(r: Question, i: number) {
        const running = s.busy && i === rows.length - 1
        const distance = Math.abs(i - center)
        // Enlarge the focused bar and its three nearest neighbors on either
        // side. Bound the base length so even the largest bar fits the
        // measured gutter.
        const length = Math.min(cfg.length, barWidth / RAIL_SCALES[0]) * (RAIL_SCALES[distance] || 1)
        const { label, help } = describe(i)
        return (
          <row h={step} w={barWidth} align="center" justify="start">
            <frame
              direction="col"
              key={'question-' + r.id}
              w={length}
              h={step}
              justify="center"
              focusable={true}
              help={help}
              helpSide="right"
              label={label}
              onHover={(e) => {
                if (!isCurrent()) return
                hover = e.entered ? i : null
                redraw()
              }}
              onPress={() => {
                if (!isCurrent()) return
                panel.dismissTransient()
                go(i)
              }}
              onContextMenu={() => {
                if (!isCurrent()) return
                const y = top + boxHeight / 2 + (i - first + 0.5 - capacity / 2) * step
                panel.open(left + barWidth + 4, y, i, rows.length)
              }}
            >
              <box
                w={length}
                h={3}
                radius={2}
                fill={running ? 'accent' : i === current || i === hover ? 'text-strong' : 'text-weaker'}
              />
            </frame>
          </row>
        )
      }
      // Page long conversations around the active anchor. Boundary
      // buttons jump to the adjacent question outside the visible slice.
      const page = rows.slice(first, first + capacity).map((r, i) => bar(r, first + i))
      function go(i: number) {
        if (!isCurrent() || !rows[i]) return
        const id = rows[i].id
        if (!timeline.ScrollToMessage(s.id, id, { highlight: true })) {
          host.notify(tr('nav.unavailable'))
          return
        }
        selection = { id, settled: false }
        settle()
        redraw()
      }
      function arrow(text: string, target: () => number, help: string) {
        return (
          <col
            h={step}
            w={barWidth}
            justify="center"
            focusable={true}
            role="button"
            label={help}
            help={help}
            onPress={() => go(target())}
          >
            <text size={10} color="text-weak" weight="semibold">
              {text}
            </text>
          </col>
        )
      }
      if (first > 0) page.unshift(arrow('↑', () => first - 1, tr('nav.previous')))
      if (first + capacity < rows.length) page.push(arrow('↓', () => first + capacity, tr('nav.next')))
      const rail = (
        <row
          key="question-rail"
          pin={{ left, top, bottom }}
          w={railWidth}
          align="center"
          justify="start"
          clip={true}
        >
          <col gap={0} align="start">
            {page}
          </col>
        </row>
      )
      return panel.render({
        origin: { left: left + barWidth + 4, top },
        width: hostWidth, height, rows, current, cfg, preview: describe, go, isCurrent,
        busy: !!s.busy, settingsVersion,
      }, rail)
    })
  }
  ctx.AddSlot({ id: 'session-manager-question-nav', at: 'window.overlay', render })
  ctx.AddSlot({ id: 'session-manager-layout-probe', at: 'window.right', render: () => null })
}
export { questions, registerNavigation }
