import ui from '@opencode/ui'
import { decode, encode, luminance } from '../core/color'
import { ROW_GAP } from '../constants/metrics'
import type { Preferences, ListRow } from '../types/types'
import { PREVIEW_CHARS, type Question } from './history'
import { ROW, type Rect } from './question-panel-layout'

export type Context = {
  origin: Pick<Rect, 'left' | 'top'>
  width: number
  height: number
  rows: Question[]
  current: number
  busy: boolean
  settingsVersion: string
  cfg: Preferences['nav']
  preview: (index: number) => { label: string; help?: string }
  go: (index: number) => void
  isCurrent: () => boolean
}

// Numeric searches refer to the original position, not the filtered list.
// Match the complete question before limiting text for the preview.
export function matchingQuestions(rows: Question[], term: string) {
  if (/^\d+$/.test(term)) {
    const index = Number(term) - 1
    return index >= 0 && index < rows.length ? [index] : []
  }
  const matches: number[] = []
  rows.forEach((row, index) => {
    if (!term || row.question.toLowerCase().includes(term)) matches.push(index)
  })
  return matches
}

export function questionRows(c: Context, matches: number[], choose: (index: number) => void): ListRow[] {
  const { rows, current, cfg } = c
  const color = ui.hex(cfg.numberColor)
  // Keep the selected number solid. Tint the other badges toward a
  // contrasting background so a custom pale color stays readable.
  const light = luminance(cfg.numberColor) > 0.18
  const ink = ui.hex(light ? '#000000' : '#ffffff')
  const tint = (weight: number) =>
    ui.hex(encode(decode(cfg.numberColor).map((channel) => channel * weight + (light ? 0 : 255) * (1 - weight))))
  const border = tint(0.38),
    background = tint(0.08)
  const badgeWidth = Math.max(24, String(rows.length).length * 7 + 8)
  function item(i: number) {
    const r = rows[i],
      selected = current === i
    const { label, help } = c.preview(i)
    return (
      <row
        key={'turn-' + r.id}
        w="full"
        h={ROW}
        align="center"
        gap={7}
        px={7}
        radius={6}
        role="button"
        focusable={true}
        label={label}
        help={help}
        helpSide="right"
        hover="surface-hover"
        fill={selected ? 'surface-selected' : undefined}
        onPress={() => choose(i)}
      >
        {cfg.numbers ? (
          <box
            w={badgeWidth}
            h={17}
            radius={4}
            center={true}
            shrink={false}
            fill={selected ? color : background}
            border={selected ? color : border}
            borderWidth={1}
          >
            <text size={11} weight="semibold" color={selected ? ink : color}>
              {String(i + 1)}
            </text>
          </box>
        ) : null}
        <text
          size={13}
          grow={1}
          shrink={true}
          truncate={true}
          color={selected ? 'text-strong' : 'text-base'}
          weight={selected ? 'medium' : 'regular'}
        >
          {r.question.slice(0, PREVIEW_CHARS).replace(/\s+/g, ' ').trim() || label}
        </text>
      </row>
    )
  }
  return matches.map((i, position) => ({
    key: 'turn-' + rows[i].id,
    height: ROW + (position === matches.length - 1 ? 0 : ROW_GAP),
    render: () => item(i),
  }))
}
