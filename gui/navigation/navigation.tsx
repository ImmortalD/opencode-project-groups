import { questions, questionHistory, type Question } from './history'
import { tr } from '../i18n/index'
import type { Host, Store, LayoutObserver, WindowMetrics } from '../types/types'
import { legacyMeasure } from './sidebar-measure'
import { railBounds } from './geometry'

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
  const RAIL = 72
  const layout = host.svc('Layout')

  let hover: number | null = null,
    refreshRoute = true,
    timelinePending = false
  const redraw = () => version.Fire()
  const { histories, loading, loadHistory } = questionHistory(server, redraw)
  const { measureSidebar, isProbing } = legacyMeasure(layout, redraw)
  timeline.Changed.Connect(() => {
    if (timelinePending) return
    timelinePending = true
    task.delay(0.15, () => {
      timelinePending = false
      redraw()
    })
  })
  timeline.ActiveMessageChanged.Connect(redraw)
  sessions.RoutedChanged.Connect(() => {
    hover = null
    refreshRoute = true
    redraw()
  })
  host.svc('Store').Value('preferences', {}).Changed.Connect(redraw)

  function render(view: View, props: WindowOverlaySlotProps) {
    const settingsVersion = changed.Version()
    const redrawVersion = version.Version()
    const windowHeight = Number(props?.height)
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
    const sideOpen = layout.RegionOpen?.(s.id)
    let rawSide = 0
    try {
      rawSide = Number(layout.SideWidth?.()) || 0
    } catch {}
    const side = sideOpen ? rawSide : 0
    const hostWidth = props.width ?? 0
    const width = hostWidth - side,
      height = props.height ?? (measure ? 0 : 640)
    const preferredWidth = Math.max(RAIL, Math.ceil(cfg.length * 2.6) + 18)
    const snapshot = measure?.snapshot?.()
    let bounds = snapshot ? railBounds(snapshot, width, height, preferredWidth, cfg.distance) : null
    if (!bounds && !measure) {
      const sidebar = measureSidebar(hostWidth, rawSide, s.serverId + ':' + s.id, sideOpen)
      // Share the measured sidebar content width, independent of the rail gap.
      if (sidebar != null && sidebar > 0 && metrics.sidebarWidth !== sidebar) {
        metrics.sidebarWidth = sidebar
        task.delay(0, () => changed.Fire())
      }
      if ((isProbing() && !(sideOpen && sidebar != null)) || hostWidth < 1100) return null
      const gap = cfg.distance
      if (sidebar != null) {
        // SideWidth excludes the 8-point resize handle included in Bounds('sidebar').
        const left = Math.max(0, Math.round(sidebar + 8 + gap))
        const editing = host.svc('Composer')?.IsEmpty?.() === false
        const top = 94,
          bottom = editing ? Math.max(350, Math.ceil(height * 0.52)) : 150
        if (left < 0 || left + preferredWidth > width) return null
        bounds = { left, top, bottom, width: preferredWidth }
      } else {
        const gutter = (width - 248 - 952 - 16) / 2
        const fallback = Math.max(0, 248 + gap)
        if (!Number.isFinite(gutter) || fallback + preferredWidth > 248 + gutter) return null
        const editing = host.svc('Composer')?.IsEmpty?.() === false
        bounds = {
          left: fallback,
          width: preferredWidth,
          top: 94,
          bottom: editing ? Math.max(350, Math.ceil(height * 0.52)) : 150,
        }
      }
    }
    if (!bounds) return null
    const { left, top, bottom } = bounds
    const railWidth = bounds.width ?? preferredWidth
    const barWidth = Math.min(railWidth, Math.ceil(cfg.length * 2.6) + 8)
    const boxHeight = height - top - bottom
    if (boxHeight < 3 * (cfg.gap + 4)) return null
    const active = timeline.ActiveMessage()
    const key = [
      s.serverId,
      s.id,
      s.busy,
      settingsVersion,
      redrawVersion,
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
      const hkey = s.serverId + ':' + s.id
      const base = histories.get(hkey)
      if (refreshRoute && !loading.has(hkey)) {
        refreshRoute = false
        loadHistory(s, !!base)
      } else if (base === undefined) loadHistory(s, false)
      const live = questions(timeline.Turns(s.id))
      let rows: Question[]
      if (base && base.length) {
        rows = base.map((r) => ({ ...r }))
        const index = new Map(rows.map((r) => [r.id, r]))
        for (const r of live) {
          const cur = index.get(r.id)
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
      } else rows = live
      if (!rows.length) return null
      const index = rows.findIndex((r) => r.ids.includes(active ?? ''))
      const current = index < 0 ? rows.length - 1 : index
      const center = hover == null ? current : hover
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
      const first = Math.max(0, Math.min(current - Math.floor(capacity / 2), Math.max(0, rows.length - capacity)))
      function isCurrent() {
        const live = sessions.Routed()
        return !!live && live.id === s.id && live.serverId === s.serverId && host.current() === s.serverId
      }
      function bar(r: Question, i: number) {
        const running = s.busy && i === rows.length - 1
        const distance = Math.abs(i - center)
        // 当前提问及相邻三条按距离逐级放大。
        const length = Math.min(cfg.length, barWidth / 2.6) * ([2.6, 1.85, 1.4, 1.15][distance] || 1)
        const time = r.timestamp ? host.svc('I18n').Date(r.timestamp, 'dateTime') : ''
        const label = tr('nav.question', { index: i + 1, time })
        const preview = [label, r.question]
        if (cfg.preview === 'qa') {
          if (running) preview.push(tr('nav.responding'))
          else if (r.answer) preview.push(r.answer)
        }
        function jump() {
          if (!isCurrent()) return
          if (!timeline.ScrollToMessage(s.id, r.id, { highlight: true })) host.notify(tr('nav.unavailable'))
        }
        return (
          <row h={step} w={barWidth} align="center" justify="start">
            <col
              key={'question-' + r.id}
              w={length}
              h={step}
              justify="center"
              focusable={true}
              help={cfg.preview === 'off' ? undefined : preview.join('\n')}
              helpSide="right"
              label={label}
              onHover={(e) => {
                if (!isCurrent()) return
                hover = e.entered ? i : null
                redraw()
              }}
              onPress={jump}
            >
              <box
                w={length}
                h={3}
                radius={2}
                fill={running ? 'accent' : i === current || i === hover ? 'text-strong' : 'text-weaker'}
              />
            </col>
          </row>
        )
      }
      // 超长对话按当前锚点分段，仍可经边界按钮跳到相邻段。
      const page = rows.slice(first, first + capacity).map((r, i) => bar(r, first + i))
      function go(i: number) {
        if (!isCurrent()) return
        if (!timeline.ScrollToMessage(s.id, rows[i].id, { highlight: true }))
          host.notify(tr('nav.unavailable'))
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
      return (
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
    })
  }
  ctx.AddSlot({ id: 'project-groups-question-nav', at: 'window.overlay', render })
  ctx.AddSlot({ id: 'project-groups-layout-probe', at: 'window.right', render: () => null })
}
export { questions, registerNavigation }
