import { tr } from '../i18n/index'
import { textWidth } from '../constants/metrics'
import type { Config, SummaryField, SessionRow } from '../types/types'
import ui from '@opencode/ui'
import { weak } from './controls'
import { labels } from '../core/groups'
import { elapsed, line } from '../core/query'
export const summaryNames = (): Record<string, string> => ({
  ...labels,
  pending: tr('status.pending'),
  error: tr('status.errors'),
  sessions: tr('status.sessions'),
})
function indicator(k: string, ink: string) {
  const color = ui.hex(ink)
  if (k === 'running') return ui.icon('refresh', { size: 11, spin: true, color })
  if (k === 'unread') return <box w={7} h={7} radius={4} fill={color} />
  const d =
    k === 'pending'
      ? 'M6 9 C6 1 18 1 18 9 C18 14 21 16 21 16 L3 16 C3 16 6 14 6 9 Z M10 20 Q12 22 14 20'
      : 'M9 9 L15 15 M15 9 L9 15'
  const shapes: UiCanvasProps['shapes'] = [{ kind: 'path', d, stroke: color, strokeWidth: 2 }]
  if (k === 'error') shapes.push({ kind: 'circle', center: [12, 12], radius: 10, stroke: color, strokeWidth: 2 })
  return <canvas w={12} h={12} viewBox={[24, 24]} shapes={shapes} />
}
function summaryItems(c: Config, n: Record<string, number>, field: SummaryField) {
  return (c[field] ?? [])
    .filter((k) => c[`${field}Shown`]![k] && n[k] > 0)
    .flatMap((k) => {
      const parts = c[`${field}Parts`]![k] || ['number', 'text']
      if (!parts.length) return []
      return [{ k, parts, number: String(n[k] ?? 0), color: c[`${field}DotColors`]![k] }]
    })
}
export type SummaryItem = ReturnType<typeof summaryItems>[number]
function inlineSummary(items: SummaryItem[], props: UiBoxProps = {}, available = Infinity) {
  if (!items.length) return null
  const names = summaryNames()
  // 预留图标、等宽数字和间距。窄栏先去掉有图标的状态文案。
  const width = ({ k, parts, number }: SummaryItem) =>
    (parts.includes('dot') ? 14 : 0) +
    (parts.includes('number') ? 7 * number.length : 0) +
    (parts.includes('text') ? textWidth(names[k], 10) + 4 : 0)
  const fits = (xs: SummaryItem[]) => xs.reduce((sum, x) => sum + width(x), 0) + 7 * (xs.length - 1) <= available
  const compact = !fits(items)
  const help = compact ? items.map((x) => x.number + ' ' + names[x.k]).join(' · ') : undefined
  if (compact)
    items = items.map((x) => (x.parts.includes('dot') ? { ...x, parts: x.parts.filter((p) => p !== 'text') } : x))
  const dense = !fits(items)
  let remaining = available
  const nodes = []
  for (const [i, item] of items.entries()) {
    const { k, parts, number, color } = item
    remaining -= width(item) + (i ? 3 : 0)
    if (dense && remaining < (i === items.length - 1 ? 0 : 13)) {
      nodes.push(
        <text size={10} color="text-weak">
          {'…'}
        </text>,
      )
      break
    }
    const bits = []
    let text = ''
    function flush() {
      const ink = !color
        ? 'text-weak'
        : ['unread', 'projects', 'sessions'].includes(k)
          ? ui.hex(color)
          : 'text-interactive'
      if (text)
        bits.push(
          <text size={10} weight="medium" color={ink} tabular={true}>
            {text}
          </text>,
        )
      text = ''
    }
    for (const part of parts) {
      if (part === 'dot') {
        flush()
        bits.push(indicator(k, color))
      } else text += (text ? ' ' : '') + (part === 'number' ? number : names[k])
    }
    flush()
    nodes.push(
      <row align="center" gap={2}>
        {bits}
      </row>,
    )
  }
  return (
    <row key="inline-summary" align="center" gap={dense ? 3 : 7} help={help} clip={true} {...props}>
      {nodes}
    </row>
  )
}
const pageHeight = 24
function loadRow(
  shown: number,
  total: number,
  size: number,
  change: (n: number) => void,
  pl = 0,
  disabled = false,
) {
  const action = (label: string, n: number, help: string) => (
    <row
      role="button"
      label={label}
      help={help}
      disabled={disabled}
      focusable={!disabled}
      h={pageHeight}
      align="center"
      shrink={false}
      radius={4}
      hover={disabled ? undefined : 'surface-hover'}
      onPress={() => {
        if (!disabled) change(n)
      }}
    >
      <text size={11} color="text-weak">
        {label}
      </text>
    </row>
  )
  return (
    <row w="full" h={pageHeight} align="center" gap={8} pl={pl} pr={4}>
      <text size={11} shrink={true} truncate={true} color="text-weak">
        {shown === total
          ? tr('page.showingAll', { total })
          : tr('page.showing', { shown, total })}
      </text>
      {shown === total
        ? [action(tr('page.first'), size, tr('page.firstHint'))]
        : [
            action(tr('page.more'), shown + size, tr('page.moreHint', { size })),
            action(tr('page.all'), Infinity, tr('page.allHint', { count: total - shown })),
          ]}
    </row>
  )
}
function rowInfo(x: Partial<SessionRow>, key: string, c: Config, now: number, offset: (ms: number) => number) {
  const names = summaryNames()
  const time = x.busy
    ? key !== 'unread' && c.duration
      ? elapsed(now - (x.started ?? NaN))
      : ''
    : key !== 'running' && x.unread && c.unreadDuration && elapsed(x.duration ?? NaN)
      ? tr('time.took', { duration: elapsed(x.duration ?? NaN) })
      : ''
  const field = key === 'projects' ? 'projectSummary' : 'headerSummary'
  const icons = (c[field] ?? [])
    .filter(
      (k) => c.sessionStatuses.includes(k) && (k === 'running' ? x.busy : x[k as 'pending' | 'error' | 'unread']),
    )
    .map((k) => (
      <row key={'session-status-' + k} help={names[k]} label={names[k]} align="center" shrink={false}>
        {indicator(k, c[`${field}DotColors`]![k])}
      </row>
    ))
  return { info: line(x, now, c, offset), time: time ? weak(time) : null, icons }
}
export { summaryItems, inlineSummary, loadRow, pageHeight, rowInfo }
