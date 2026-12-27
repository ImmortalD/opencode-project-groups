import { indicator, indicatorSize } from './indicator'
import { loadRow, pageHeight } from './pagination'
import { GROUP, STATUS, SUMMARY, PART, PARTS, isStatus } from '../constants/groups'
import { COUNT_TEXT_COLOR } from '../constants/colors'
import { SUMMARY_GAP, textWidth } from '../constants/metrics'
import { readSummary } from '../core/summary'
import { hasStatus } from '../core/status'
import { tr } from '../i18n/index'
import type { Config, SummaryField, SessionRow } from '../types/types'
import ui from '@opencode/ui'
import { weak } from './controls'
import { labels } from '../core/groups'
import { elapsed, line } from '../core/time'
export const summaryNames = (): Record<string, string> => ({
  ...labels,
  pending: tr('status.pending'),
  error: tr('status.errors'),
  input: tr('status.input'),
  sessions: tr('status.sessions'),
})
function summaryItems(c: Config, n: Record<string, number>, field: SummaryField) {
  const summary = readSummary(c, field)
  return summary.order
    .filter((k) => summary.shown[k] && n[k] > 0)
    .flatMap((k) => {
      const parts = summary.parts[k] ?? PARTS
      if (!parts.length) return []
      return [{ k, parts, number: String(n[k] ?? 0), color: summary.colors[k] }]
    })
}
export type SummaryItem = ReturnType<typeof summaryItems>[number]
function inlineSummary(
  items: SummaryItem[],
  props: UiBoxProps = {},
  available = Infinity,
  animateRunning = false,
) {
  if (!items.length) return null
  const names = summaryNames()
  // 预留图标、等宽数字和间距。窄栏先去掉有图标的状态文案。
  const width = ({ k, parts, number }: SummaryItem) =>
    (parts.includes(PART.ICON) ? indicatorSize(k) + 2 : 0) +
    (parts.includes(PART.NUMBER) ? 7 * number.length : 0) +
    (parts.includes(PART.TEXT) ? textWidth(names[k], 10) + 4 : 0)
  const fits = (xs: SummaryItem[], gap: number) =>
    xs.reduce((sum, x) => sum + width(x), 0) + gap * (xs.length - 1) <= available
  const dense = !fits(items, SUMMARY_GAP.NORMAL)
  const compact = dense && !fits(items, SUMMARY_GAP.COMPACT)
  const help = compact ? items.map((x) => x.number + ' ' + names[x.k]).join(' · ') : undefined
  if (compact) {
    // 先收起中间项的文字，尽量保留首项和末尾总数的说明。
    items = items.slice()
    const middle = (items.length - 1) / 2
    const order = items.map((_, i) => i).sort((a, b) => Math.abs(a - middle) - Math.abs(b - middle))
    for (const i of order) {
      const x = items[i]
      if (!x.parts.includes(PART.ICON) || !x.parts.includes(PART.TEXT)) continue
      items[i] = { ...x, parts: x.parts.filter((p) => p !== PART.TEXT) }
      if (fits(items, SUMMARY_GAP.COMPACT)) break
    }
  }
  let remaining = available
  const nodes = []
  for (const [i, item] of items.entries()) {
    const { k, parts, number, color } = item
    remaining -= width(item) + (i ? SUMMARY_GAP.COMPACT : 0)
    if (compact && remaining < (i === items.length - 1 ? 0 : 13)) {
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
        : k === SUMMARY.PROJECTS || k === SUMMARY.SESSIONS
          ? ui.hex(parts.includes(PART.ICON) ? COUNT_TEXT_COLOR : color)
          : k === STATUS.UNREAD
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
      if (part === PART.ICON) {
        flush()
        bits.push(indicator(k, color, animateRunning))
      } else text += (text ? ' ' : '') + (part === PART.NUMBER ? number : names[k])
    }
    flush()
    nodes.push(
      <row align="center" gap={2}>
        {bits}
      </row>,
    )
  }
  return (
    <row
      key="inline-summary"
      align="center"
      gap={dense ? SUMMARY_GAP.COMPACT : SUMMARY_GAP.NORMAL}
      help={help}
      clip={true}
      {...props}
    >
      {nodes}
    </row>
  )
}
function rowInfo(
  x: Partial<SessionRow>,
  key: string,
  c: Config,
  now: number,
  offset: (ms: number) => number,
  animateRunning = false,
) {
  const names = summaryNames()
  const duration = !x.busy && x.unread && c.unreadDuration ? elapsed(x.duration ?? NaN) : ''
  const time = x.busy
    ? key !== GROUP.UNREAD && c.duration
      ? elapsed(x.pausedMs ?? (now - (x.started ?? NaN)))
      : ''
    : key !== GROUP.RUNNING && duration
      ? tr('time.took', { duration })
      : ''
  const field = key === GROUP.PROJECTS ? 'projectSummary' : 'headerSummary'
  const summary = readSummary(c, field)
  const icons = summary.order
    .filter(isStatus)
    .filter((key) => c.sessionStatuses.includes(key) && hasStatus(x, key))
    .map((k) => (
      <row key={'session-status-' + k} help={names[k]} label={names[k]} align="center" shrink={false}>
        {indicator(k, summary.colors[k], animateRunning)}
      </row>
    ))
  return { info: line(x, now, c, offset), time: time ? weak(time) : null, icons }
}
export { indicator, summaryItems, inlineSummary, loadRow, pageHeight, rowInfo }
