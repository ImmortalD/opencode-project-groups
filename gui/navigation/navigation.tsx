import { sessionKey } from '../core/keys'
import { questions, questionHistory, type Question } from './history'
import { tr } from '../i18n/index'
import type { Host, Store, LayoutObserver, WindowMetrics } from '../types/types'
import { fallbackPosition } from './fallback'
import { railBounds } from './geometry'
import { LEGACY_RAIL_INSETS, RAIL_SCALES, RAIL_WIDTH } from './constants'
import { PREVIEW } from '../constants/options'

function mergeQuestions(base: Question[] | undefined, live: Question[]) {
  if (!base?.length) return live
  const rows = base.map((r) => ({ ...r }))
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
  return rows
}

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
  // 高亮、悬停和布局变化不改变提问内容。仅保留当前会话合并后的结果。
  let merged: { key: string; rows: Question[] } | undefined
  function refreshQuestions() {
    merged = undefined
    redraw()
  }
  const { histories, loading, loadHistory } = questionHistory(server, refreshQuestions)
  const fallback = measure ? null : fallbackPosition(layout, metrics, redraw, changed)
  timeline.Changed.Connect(() => {
    if (timelinePending) return
    timelinePending = true
    task.delay(0.15, () => {
      timelinePending = false
      refreshQuestions()
    })
  })
  timeline.ActiveMessageChanged.Connect(redraw)
  sessions.RoutedChanged.Connect(() => {
    hover = null
    refreshRoute = true
    refreshQuestions()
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
      // 输入文字或添加附件不代表输入区占用半屏，避免长会话突然切换为分页。
      bounds = { left, width: preferredWidth, ...LEGACY_RAIL_INSETS }
    }
    if (!bounds) return null
    const { left, top, bottom } = bounds
    const railWidth = bounds.width ?? preferredWidth
    const barWidth = Math.min(railWidth, Math.ceil(cfg.length * RAIL_SCALES[0]) + 8)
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
        const length = Math.min(cfg.length, barWidth / RAIL_SCALES[0]) * (RAIL_SCALES[distance] || 1)
        const time = r.timestamp ? host.svc('I18n').Date(r.timestamp, 'dateTime') : ''
        const label = tr('nav.question', { index: i + 1, time })
        const preview = [label, r.question]
        if (cfg.preview === PREVIEW.ANSWER) {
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
              help={cfg.preview === PREVIEW.OFF ? undefined : preview.join('\n')}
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
        if (!timeline.ScrollToMessage(s.id, rows[i].id, { highlight: true })) host.notify(tr('nav.unavailable'))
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
