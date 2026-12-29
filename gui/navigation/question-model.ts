import { PREVIEW_CHARS, type Question } from './history'
import type { Preferences } from '../types/types'
import { PREVIEW } from '../constants/options'
import { tr } from '../i18n/index'

// Start with the complete question history, then overlay richer
// live turns by user message ID. Either source can arrive first
// when a session opens.
export function mergeQuestions(base: Question[] | undefined, live: Question[]) {
  if (!base?.length) return live
  const rows = base.map((r) => ({ ...r }))
  const index = new Map(rows.map((r) => [r.id, r]))
  for (const r of live) {
    const cur = index.get(r.id)
    // A partially loaded turn may have no answer text yet. Replace only
    // populated fields so loading a new slice cannot erase a useful preview.
    if (cur) {
      // A timeline slice can end before the answer. Retain known anchors
      // until a complete server reload removes the originating question.
      if (r.ids.length > 1) cur.ids = Array.from(new Set([...cur.ids, ...r.ids]))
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

export function railPage(boxHeight: number, count: number, current: number, gap: number) {
  // Prefer the configured spacing. Compress only while every bar
  // retains a usable hit area; otherwise reserve two slots for
  // navigation between sections.
  const preferred = gap + 4
  let step = preferred,
    capacity = Math.max(1, Math.floor(boxHeight / preferred))
  if (count * preferred <= boxHeight) {
    capacity = count
  } else {
    const fit = Math.floor(boxHeight / count)
    if (fit >= 9) {
      step = fit
      capacity = count
    } else capacity = Math.max(1, Math.floor(boxHeight / preferred) - 2)
  }
  // Center the visible slice on the current question and clamp both
  // ends. Hover changes the emphasis without moving the slice
  // under the pointer.
  const first = Math.max(0, Math.min(current - Math.floor(capacity / 2), Math.max(0, count - capacity)))

  return { first, capacity, step }
}

export function questionPreview(rows: Question[], cfg: Preferences['nav'], busy: boolean, i18n: I18nService) {
  // Always count the merged conversation, including rows outside
  // the visible rail page and rows excluded by panel search.
  function describe(i: number) {
    const r = rows[i]
    const time = r.timestamp ? i18n.Date(r.timestamp, 'dateTime') : ''
    const index = cfg.total ? `${i + 1}/${rows.length}` : i + 1
    const label = tr('nav.question', { index, time })
    const preview = [label, r.question.slice(0, PREVIEW_CHARS)]
    if (cfg.preview === PREVIEW.ANSWER) {
      if (busy && i === rows.length - 1) preview.push(tr('nav.responding'))
      else if (r.answer) preview.push(r.answer)
    }
    return { label, help: cfg.preview === PREVIEW.OFF ? undefined : preview.join('\n') }
  }
  return describe
}
