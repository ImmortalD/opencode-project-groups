import { sessionKey } from '../core/keys'
import { tr } from '../i18n/index'
import { cursorTracker, PAGE_SIZE, sessionPath } from '../services/session-api'

// The user message is the jump target. Keep all reply IDs as
// aliases so scrolling through any part of an answer highlights its
// originating question.
interface Question {
  id: string
  ids: string[]
  timestamp: number
  question: string
  answer: string
}
interface HistoryPage {
  data?: { id: string; type: string; text?: string; time?: { created?: number } }[]
  cursor?: { next?: string }
}

// Limit each tooltip excerpt to 220 characters so a long exchange
// leaves the conversation visible.
export const PREVIEW_CHARS = 220

// Walk turns in timeline order. Several assistant messages may
// belong to one question; ignore leading replies when the loaded
// slice begins in the middle of a turn.
function questions(turns: TurnSummary[]) {
  const rows = []
  let last
  for (const t of turns) {
    if (t.role === 'user') {
      last = {
        id: t.messageId,
        ids: [t.messageId],
        // Search needs the entire question. Only its display excerpt is clipped.
        question: String(t.text || ''),
        timestamp: t.timestamp || 0,
        answer: '',
      }
      rows.push(last)
    } else if (last && t.role === 'assistant') {
      last.ids.push(t.messageId)
      last.answer = (last.answer + ' ' + String(t.text || '')).trim().slice(0, PREVIEW_CHARS)
    }
  }
  return rows
}

// Keep history per server and session. The timeline exposes only
// loaded turns, while the rail also needs earlier questions
// outside that window.
const MAX_SESSIONS = 20
const MAX_TEXT_UNITS = (5 * 1024 * 1024) / 2
const REVISIT_MS = 30_000
interface Entry {
  rows: Question[]
  units: number
  loaded?: number
  version?: number
  updated?: number
}

export function questionHistory(server: ServerService, now: () => number, redraw: () => void) {
  const histories = new Map<string, Entry>()
  const loading = new Set<Entry>()
  let active = ''
  // Count UTF-16 text units, not JS object overhead. Keep the active
  // conversation searchable even when it exceeds the entire cache budget.
  function trim() {
    let units = 0
    for (const entry of histories.values()) units += entry.units
    for (const [key, entry] of histories) {
      if (histories.size <= MAX_SESSIONS && units <= MAX_TEXT_UNITS) break
      if (key === active) continue
      histories.delete(key)
      units -= entry.units
    }
  }
  function visit(s: Session) {
    const hkey = sessionKey(s.serverId, s.id)
    active = hkey
    const entry: Entry = histories.get(hkey) ?? { rows: [], units: 0 }
    histories.delete(hkey)
    histories.set(hkey, entry)
    trim()
    const version = s.messagesVersion,
      updated = s.updated
    const age = now() - (entry.loaded ?? -Infinity)
    if (age >= 0 && age < REVISIT_MS && entry.version === version && entry.updated === updated) return
    if (loading.has(entry)) return
    loading.add(entry)
    task.spawn(async () => {
      try {
        if (server.IsLive && !server.IsLive()) throw Error('offline')
        const path = sessionPath(server, s.id) + '/message'
        // These pages contain only user messages. Preserve answer previews
        // from earlier turns when refreshing the question list.
        const rows: Question[] = [],
          seen = new Set()
        // Track message IDs and cursors separately. Overlapping pages can
        // contain valid new questions even when their first rows have
        // already been seen.
        const advance = cursorTracker()
        let url = path + `?limit=${PAGE_SIZE}&order=asc&type=user`
        while (url) {
          const res = await server.RequestAsync<HistoryPage>('GET', url, undefined, {
            server: s.serverId,
          })
          if (histories.get(hkey) !== entry) return
          if (!res.ok) throw Error(res.error || tr('error.questions'))
          const data = res.json?.data
          if (!Array.isArray(data)) throw Error(tr('error.questions'))
          for (const m of data) {
            if (m?.type !== 'user' || !m.id || seen.has(m.id)) continue
            seen.add(m.id)
            rows.push({
              id: m.id,
              ids: [m.id],
              question: String(m.text || ''),
              timestamp: m.time?.created || 0,
              answer: '',
            })
          }
          // Follow the server's cursor until the stream ends or repeats. A
          // fixed page limit would silently remove navigation targets from
          // long conversations.
          const next = advance(res.json?.cursor?.next, data.length)
          if (!next) break
          url = path + `?limit=${PAGE_SIZE}&type=user&cursor=` + server.EncodeUri(next)
        }
        // Publish only a complete page sequence. On failure retain the
        // previous good history and still allow the live timeline to supply
        // recent questions.
        const previous = new Map(entry.rows.map((row) => [row.id, row]))
        for (const row of rows) {
          const old = previous.get(row.id)
          if (old) {
            row.answer = old.answer
            row.ids = old.ids
          }
        }
        Object.assign(entry, { rows, loaded: now(), version, updated })
        entry.units = textUnits(rows)
        trim()
      } catch {
        // Retry on the next visit without starting a render/retry loop.
        entry.loaded = undefined
      } finally {
        loading.delete(entry)
        if (active === hkey && histories.get(hkey) === entry) redraw()
      }
    })
  }

  function textUnits(rows: Question[]) {
    return rows.reduce((sum, row) => sum + row.question.length + row.answer.length, 0)
  }
  // Live replies may leave the native timeline after another page is
  // loaded. Retain their bounded excerpts and message aliases together.
  function remember(key: string, rows: Question[]) {
    const entry = histories.get(key)
    if (!entry) return
    entry.rows = rows
    entry.units = textUnits(rows)
    trim()
  }
  return {
    visit,
    remember,
    get: (key: string) => histories.get(key)?.rows,
    forget: (key: string) => histories.delete(key),
  }
}
export { questions, type Question }
