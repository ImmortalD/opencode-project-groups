import ui from '@opencode/ui'
import { tr } from '../i18n/index'
import { decode, encode, luminance } from '../core/color'
import { pinIcon } from '../components/controls'
import { ROW_GAP, TOOLBAR_HEIGHT } from '../constants/metrics'
import type { Preferences, ListRow } from '../types/types'
import { scrollingList } from '../sidebar/viewport'
import { PREVIEW_CHARS, type Question } from './history'

// Keep the controls below the top resize strip and leave room
// for all eight buttons even at the narrowest width.
const PANEL = { width: 340, minWidth: 276, minHeight: 112, margin: 8, inset: 6, edge: 5, corner: 10 }
const ROW = 30
const BUTTON = 26
const BORDER = 1
const MAX_INITIAL_ROWS = 11
const LEAVE_DELAY = 0.18
const TOP_INSET = PANEL.edge - BORDER
const HEADER_HEIGHT = BUTTON + 2 * ROW_GAP
const CHROME = HEADER_HEIGHT + TOP_INSET + PANEL.inset + 2 * BORDER
const glyphs = {
  first: 'M5 3H19 M12 21V7 M6 13L12 7L18 13',
  up: 'M12 21V3 M5 10L12 3L19 10',
  down: 'M12 3V21 M5 14L12 21L19 14',
  last: 'M5 21H19 M12 3V17 M6 11L12 17L18 11',
  search: 'M17 10A7 7 0 1 1 3 10A7 7 0 1 1 17 10 M15 15L21 21',
  minimize: 'M4 12H20',
  close: 'M5 5L19 19 M19 5L5 19',
}
type Rect = { left: number; top: number; width: number; height: number }
type Context = {
  origin: Pick<Rect, 'left' | 'top'>
  width: number
  height: number
  rows: Question[]
  current: number
  busy: boolean
  settingsVersion: number
  cfg: Preferences['nav']
  preview: (index: number) => { label: string; help?: string }
  go: (index: number) => void
  isCurrent: () => boolean
}
const clamp = (v: number, min: number, max: number) => Math.max(min, Math.min(max, v))
const initialHeight = (count: number) => Math.max(PANEL.minHeight,
  CHROME + Math.min(MAX_INITIAL_ROWS, count) * (ROW + ROW_GAP) - ROW_GAP)

// The immutable start rectangle is shared across redraws: Desktop
// reports cumulative drag deltas, including on the release event.
function adjust(start: Rect, edge: string, dx: number, dy: number, width: number, height: number): Rect {
  const { margin, minWidth, minHeight } = PANEL
  const w = Math.min(start.width, width - 2 * margin)
  const h = Math.min(start.height, height - 2 * margin)
  const x = clamp(start.left, margin, width - w - margin)
  const y = clamp(start.top, margin, height - h - margin)
  if (!edge) return {
    left: clamp(x + dx, margin, width - w - margin),
    top: clamp(y + dy, margin, height - h - margin),
    width: w, height: h,
  }
  // Moving a leading edge changes the origin as well as the extent.
  const left = edge.includes('w') ? clamp(x + dx, margin, x + w - minWidth) : x
  const top = edge.includes('n') ? clamp(y + dy, margin, y + h - minHeight) : y
  const right = edge.includes('e') ? clamp(x + w + dx, x + minWidth, width - margin) : x + w
  const bottom = edge.includes('s') ? clamp(y + h + dy, y + minHeight, height - margin) : y + h
  return { left, top, width: right - left, height: bottom - top }
}

export function questionPanel(ctx: WindowContext, redraw: () => void) {
  const editor = ctx.CreateEditor()
  let rect: Rect | undefined, start: Rect | undefined
  let pinned = false, searching = false
  // A manual minimize keeps the expanded bounds. The default launcher
  // follows the rail until the user moves or resizes the panel.
  let minimized: Rect | undefined, hidden = false, peeking = false
  let defaultMini: boolean | undefined, hoverToken = 0
  let reveal: number | undefined, active: string | undefined
  let list = scrollingList('questions', redraw)
  let matches: number[] = []
  let source: Question[] | undefined, query = '', revision = 0
  let cached: { version: string; entries: ListRow[] } | undefined
  const layout = ctx.GetService('Layout')
  let focusConnection: Connection | undefined
  let focusRequest = 0
  function focusPanel() {
    const request = ++focusRequest
    task.delay(0, () => { if (request === focusRequest && rect && !searching) layout.Focus?.('questions-panel') })
  }

  function clearSearch() {
    focusRequest++
    focusConnection?.Disconnect()
    focusConnection = undefined
    searching = false
    if (editor.Focused?.()) editor.Blur()
    if (editor.Text()) editor.SetText('')
    active = undefined
  }
  function close() {
    hoverToken++
    peeking = false
    rect = start = undefined
    pinned = false
    source = undefined
    cached = undefined
    list = scrollingList('questions', redraw)
    clearSearch()
  }
  function minimize(remember = true) {
    if (remember) minimized = rect
    hidden = false
    close()
    redraw()
  }
  function dismissTransient() {
    if (rect && !pinned) {
      if (peeking) return minimize(false)
      close()
      redraw()
    }
  }
  function routeChanged() {
    minimized = undefined
    hidden = false
    if (!rect) return
    if (!pinned) close()
    else {
      clearSearch()
      start = source = undefined
      cached = undefined
      reveal = undefined
      list = scrollingList('questions', redraw)
    }
  }
  function open(left: number, y: number, index: number, count: number) {
    peeking = hidden = false
    hoverToken++
    clearSearch()
    if (!pinned || !rect) {
      const height = rect?.height ?? initialHeight(count)
      rect = { left, top: Math.round(y - height / 2), width: rect?.width ?? PANEL.width, height }
    }
    reveal = index
    redraw()
    focusPanel()
  }
  // Moving between search and the composer leaves the query unchanged.
  // Invalidate the overlay memo so Desktop sees the new keyboard focus.
  editor.FocusChanged?.Connect(() => {
    if (rect && searching) redraw()
  })
  // A composer click can arrive before the overlay loses focus.
  // Cancel outstanding autofocus without replacing either editor's text.
  function startSearch(isCurrent: () => boolean) {
    searching = true
    const request = ++focusRequest
    focusConnection = ctx.GetService('Composer')?.FocusChanged?.Connect(focused => {
      if (!focused || !searching) return
      focusRequest++
      redraw()
    })
    task.delay(0, () => { if (request === focusRequest && searching && isCurrent()) editor.Focus() })
  }
  editor.Changed.Connect(() => {
    if (!rect || !searching) return
    reveal = editor.Text().trim() ? 0 : undefined
    active = undefined
    redraw()
  })
  editor.KeyPressed.Connect((key) => {
    if (key === 'Escape' && searching) {
      clearSearch()
      redraw()
      focusPanel()
    }
  })

  // Desktop animates the overlay root between layouts. Keep the rail
  // under the same full-window parent so opening or closing the panel
  // cannot interpolate between rail-local and window coordinates.
  function overlay(c: Context, rail: UiNode, panel?: UiNode, dismiss?: () => void) {
    return (
      <frame key="nav-overlay" pin={{ left: 0, top: 0 }} w={c.width} h={c.height}>
        {dismiss ? <box key="questions-outside" w="full" h="full" onPress={() => {
          if (!c.isCurrent()) return
          // The transient backdrop consumes the first click. Hand the
          // keyboard back explicitly when leaving a search through it.
          const restore = searching
          dismiss()
          if (restore) ctx.GetService('Composer')?.Focus?.()
        }} /> : null}
        {rail}
        {panel ?? null}
      </frame>
    )
  }
  function launcher(c: Context) {
    if (hidden || (!minimized && !c.cfg.minimized)) return
    const count = `${c.current + 1}/${c.rows.length}`
    const bounds = adjust(minimized ?? {
      ...c.origin, width: PANEL.width, height: initialHeight(c.rows.length),
    }, '', 0, 0, c.width, c.height)
    // Hover must never take keyboard focus from an in-progress draft.
    function expand(hover: boolean) {
      if (rect || !c.isCurrent()) return
      rect = bounds
      peeking = hover
      reveal = c.current
      redraw()
      if (!hover) focusPanel()
    }
    return (
      <row key="questions-mini" pin={{ left: bounds.left, top: bounds.top }}
        h={BUTTON} px={9} gap={5} align="center" radius={BUTTON / 2} fill="surface-1"
        border="border-weak" borderWidth={BORDER} shadow="floating" cursor="pointer"
        focusable={true} role="button" label={`${tr('nav.expand')} ${count}`}
        onHover={e => { if (e.entered) expand(true) }} onPress={() => expand(false)}>
        <canvas w={13} h={13} viewBox={[16, 16]} shapes={[
          { kind: 'path', d: 'M2 3H14 M2 8H14 M2 13H14', stroke: 'text-base', strokeWidth: 1.6 },
        ]} />
        <text size={11} weight="medium" color="text-weak">{count}</text>
      </row>
    )
  }
  function render(c: Context, rail: UiNode) {
    const { width, height, rows, current, cfg, isCurrent } = c
    if (defaultMini !== cfg.minimized) {
      defaultMini = cfg.minimized
      hidden = false
      minimized = undefined
    }
    if (!rect) return overlay(c, rail, launcher(c))
    rect = adjust(rect, '', 0, 0, width, height)
    const box = rect
    function drag(edge: string) {
      return (e: UiEvent) => {
        if (!rect || !isCurrent()) return
        if (e.phase === 'down') start = box
        if (!start) return
        rect = e.cancelled ? start : adjust(start, edge, e.dx ?? 0, e.dy ?? 0, width, height)
        if (peeking && e.phase === 'up') minimized = rect
        if (e.phase === 'up') start = undefined
        redraw()
      }
    }
    function dismiss() {
      if (!isCurrent()) return
      close()
      redraw()
    }
    // Ignore short exits between nested controls and stale leave events
    // from a previous panel. Search and drag own their interaction.
    function hover(e: UiEvent) {
      if (!peeking || !isCurrent()) return
      const token = ++hoverToken
      if (!e.entered) task.delay(LEAVE_DELAY, () => {
        if (token === hoverToken && peeking && !start && !searching && isCurrent()) minimize(false)
      })
    }
    function button(id: keyof typeof glyphs | 'pin', label: string, press: () => void, selected = false, disabled = false) {
      return (
        <row key={'questions-' + id} w={BUTTON} h={BUTTON} center={true} radius={5}
          help={label} label={label} role="button" focusable={!disabled}
          opacity={disabled ? 0.35 : 1} fill={selected ? 'surface-selected' : undefined}
          hover={disabled ? undefined : 'surface-hover'}
          onPress={disabled ? undefined : () => { if (rect && isCurrent()) press() }}>
          {id === 'pin' ? pinIcon(selected) : <canvas w={15} h={15} viewBox={[24, 24]} shapes={[{
            kind: 'path', d: glyphs[id], strokeWidth: 1.9, stroke: selected ? 'text-interactive' : 'text-base',
          }]} />}
        </row>
      )
    }
    // Keep the original index for labels, jump targets and previews.
    // Scroll and hover updates reuse the filtered indices.
    const term = searching ? editor.Text().trim().toLowerCase() : ''
    if (source !== rows || query !== term) {
      source = rows
      query = term
      revision++
      matches = []
      const number = /^\d+$/.test(term) ? Number(term) : null
      rows.forEach((r, i) => {
        if (number !== null ? i + 1 === number : !term || r.question.toLowerCase().includes(term)) matches.push(i)
      })
    }
    const color = ui.hex(cfg.numberColor)
    // Keep the selected number solid. Tint the other badges toward a
    // contrasting background so a custom pale color stays readable.
    const light = luminance(cfg.numberColor) > 0.18
    const ink = ui.hex(light ? '#000000' : '#ffffff')
    const tint = (weight: number) => ui.hex(encode(decode(cfg.numberColor)
      .map(channel => channel * weight + (light ? 0 : 255) * (1 - weight))))
    const border = tint(0.38), background = tint(0.08)
    const badgeWidth = Math.max(24, String(rows.length).length * 7 + 8)
    function choose(i: number) {
      if (!rect || !isCurrent()) return
      // A clicked row is already visible. Leave the list under the
      // pointer while Desktop pages the conversation behind it.
      if (pinned) active = rows[i].id
      c.go(i)
      if (peeking) minimize(false)
      else if (!pinned) dismiss()
    }
    function item(i: number) {
      const r = rows[i], selected = current === i
      const { label, help } = c.preview(i)
      return (
        <row key={'turn-' + r.id} w="full" h={ROW} align="center" gap={7} px={7} radius={6}
          role="button" focusable={true} label={label} help={help} helpSide="right"
          hover="surface-hover" fill={selected ? 'surface-selected' : undefined}
          onPress={() => choose(i)}>
          {cfg.numbers ? (
            <box w={badgeWidth} h={17} radius={4} center={true} shrink={false}
              fill={selected ? color : background} border={selected ? color : border} borderWidth={1}>
              <text size={11} weight="semibold" color={selected ? ink : color}>{String(i + 1)}</text>
            </box>
          ) : null}
          <text size={13} grow={1} shrink={true} truncate={true}
            color={selected ? 'text-strong' : 'text-base'} weight={selected ? 'medium' : 'regular'}>
            {r.question.slice(0, PREVIEW_CHARS).replace(/\s+/g, ' ').trim() || label}
          </text>
        </row>
      )
    }
    // A drag or a scroll should not allocate a new closure for every
    // question. Rebuild row factories only when their content changes.
    const version = [revision, current, c.busy, c.settingsVersion, cfg.total, cfg.numbers, cfg.numberColor, cfg.preview].join(':')
    if (cached?.version !== version) {
      cached = { version, entries: matches.map((i, position) => ({
        key: 'turn-' + rows[i].id,
        height: ROW + (position === matches.length - 1 ? 0 : ROW_GAP),
        render: () => item(i),
      })) }
    }
    const { entries } = cached
    // Reveal only on explicit navigation or a changed timeline anchor.
    // Reissuing scrollToIndex on each redraw would fight wheel scrolling.
    const target = reveal ?? (active !== rows[current].id ? matches.indexOf(current) : -1)
    active = rows[current].id
    reveal = undefined
    const available = box.height - CHROME - (searching ? TOOLBAR_HEIGHT : 0)
    const content = entries.length ? list(entries, available, version + ':' + box.width, term, target >= 0 ? target : undefined)
      : <text size={12} color="text-weak" textAlign="center" w="full" mt={12}>{tr('nav.empty')}</text>
    const edges = ['n','s','w','e','nw','se','ne','sw'].map(edge => {
      const horizontal = edge.includes('w') || edge.includes('e')
      const vertical = edge.includes('n') || edge.includes('s')
      const size = edge.length === 2 ? PANEL.corner : PANEL.edge
      const cursor = !horizontal ? 'ns-resize' : !vertical ? 'ew-resize'
        : edge === 'nw' || edge === 'se' ? 'nwse-resize' : 'nesw-resize'
      return <box key={'resize-' + edge} cursor={cursor} onDrag={drag(edge)}
        pin={{ left: edge.includes('e') ? box.width - size - BORDER : -BORDER,
          top: edge.includes('s') ? box.height - size - BORDER : -BORDER }}
        w={horizontal ? size : box.width} h={vertical ? size : box.height} />
    })
    return overlay(
      c,
      rail,
      (
        <frame key="questions-panel" direction="col" pin={{ left: box.left, top: box.top }}
          w={box.width} h={box.height} radius={10} shadow="floating" fill="surface-1"
          border="border-weak" borderWidth={BORDER} px={PANEL.inset} pt={TOP_INSET} pb={PANEL.inset} clip={true}
          onHover={peeking ? hover : undefined}
          focusable={true} keys={['Escape']} onKey={() => { if (!pinned) dismissTransient() }}>
          <row w="full" h={HEADER_HEIGHT} align="center">
            <row key="questions-move" grow={1} h="full" align="center" cursor="grab"
              help={tr('nav.drag')} gap={5} px={4} onDrag={drag('')}>
              {box.width >= PANEL.width ? <text size={12} color="text-weaker">{'⠿'}</text> : null}
              <text size={12} color="text-weak" truncate={true}>{`${current + 1}/${rows.length}`}</text>
            </row>
            {button('first', tr('nav.first'), () => c.go(0), false, !current)}
            {button('up', tr('nav.up'), () => c.go(current - 1), false, !current)}
            {button('down', tr('nav.down'), () => c.go(current + 1), false, current === rows.length - 1)}
            {button('last', tr('nav.last'), () => c.go(rows.length - 1), false, current === rows.length - 1)}
            <box w={1} h={14} mx={3} fill="border-weak" />
            {button('search', tr('nav.search'), () => {
              if (searching) clearSearch()
              else startSearch(isCurrent)
              redraw()
            }, searching)}
            {button('minimize', tr('nav.minimize'), minimize)}
            {button('pin', pinned ? tr('nav.unpin') : tr('nav.pin'), () => {
              peeking = false
              pinned = !pinned
              redraw()
            }, pinned)}
            {button('close', tr('action.close'), () => {
              hidden = true
              minimized = undefined
              dismiss()
            })}
          </row>
          {searching ? <row h={TOOLBAR_HEIGHT} w="full" align="center">
            <field key="questions-field" editor={editor} placeholder={tr('nav.search')} grow={1} size="small"
              keys={['Escape']} onSubmit={() => { if (matches.length) choose(matches[0]) }} />
          </row> : null}
          {content}
          {edges}
        </frame>
      ),
      pinned || peeking ? undefined : dismiss,
    )
  }
  return { render, open, routeChanged, dismissTransient, editorVersion: () => searching ? editor.Version() : 0 }
}
