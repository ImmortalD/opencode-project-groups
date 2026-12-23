import { tr, timestampLabel } from '../i18n/index'
import type { Config, Row, SessionRow, Snapshot, Search } from '../types/types'
import { hasProject } from './groups'
export const DAY_MS = 24 * 60 * 60 * 1000
const sorts = () => [tr('sort.createdAsc'), tr('sort.createdDesc'), tr('sort.updatedAsc'), tr('sort.updatedDesc')]
const formats = () => [tr('time.smart'), tr('time.relative'), tr('time.date'), tr('time.dateTime')]
const pad = (n: number) => (n < 10 ? '0' : '') + n
function elapsed(ms: number) {
    if (!Number.isFinite(ms) || ms < 0) return ''
    const s = Math.floor(ms / 1000)
    return (s >= 3600 ? pad(Math.floor(s / 3600)) + ':' : '') + pad(Math.floor(s / 60) % 60) + ':' + pad(s % 60)
}
function stamp(ms: number | undefined, now: number, cfg: Config, offset = 0) {
    if (ms == null || !Number.isFinite(ms)) return '—'
    const diff = Math.max(0, now - ms)
    if (cfg.format >= 2 || (!cfg.format && diff > (cfg.relativeDays || 30) * DAY_MS)) {
        const iso = new Date(ms + offset * 1000).toISOString()
        return cfg.format === 3 ? iso.slice(2, 16).replace('T', ' ') : iso.slice(0, 10)
    }
    for (const [size, unit] of [
        [DAY_MS, 'ago.day'],
        [3600000, 'ago.hour'],
        [60000, 'ago.minute'],
        [1000, 'ago.second'],
    ] as const) {
        if (diff >= size) return tr(unit, { count: Math.floor(diff / size) })
    }
    return tr('time.now')
}
function line(row: Partial<SessionRow>, now: number, cfg: Config, offset: (ms: number) => number) {
    if (!cfg.line) return ''
    const fields = []
    for (const [key, label] of [
        ['created', tr('time.create')],
        ['updated', tr('time.update')],
    ] as const) {
        if (!cfg[key]) continue
        const ms = row[key]
        const value = stamp(ms, now, cfg, ms ? offset(ms) : 0)
        fields.push(timestampLabel(value, cfg[`${key}Label`] ? label : ''))
    }
    return (cfg.reverse ? fields.reverse() : fields).join(' · ')
}
function counts(rows: SessionRow[], projects?: number) {
    const ids = new Set(),
        result = { sessions: rows.length, running: 0, unread: 0, pending: 0, error: 0 }
    for (const x of rows) {
        if (hasProject(x.projectId)) ids.add(x.projectId)
        if (x.busy) result.running++
        if (x.unread) result.unread++
        if (x.pending) result.pending++
        if (x.error) result.error++
    }
    return { ...result, projects: projects ?? ids.size }
}
function rank(x: SessionRow, cfg: Config) {
    const i = cfg.priority.findIndex((k) => (k === 'running' ? x.busy : x.unread))
    return i < 0 ? cfg.priority.length : i
}
function eligible(rows: Row[], cfg: Config, now: number, status = false, all = false, order?: string[]) {
    const field = cfg.sort < 3 ? 'created' : 'updated'
    const index = new Map((order || []).map((k, i) => [k, i]))
    const sorted = rows
        .slice()
        .sort(
            (a, b) =>
                Number(!!b.pin) - Number(!!a.pin) ||
                (status ? 0 : rank(a, cfg) - rank(b, cfg)) ||
                (index.get(a.key) ?? index.size) - (index.get(b.key) ?? index.size) ||
                ((a[field] || 0) - (b[field] || 0)) * (cfg.sort % 2 ? 1 : -1),
        )
    return all || status
        ? sorted
        : sorted.filter((x) => {
              if (cfg.keep && (x.pin || x.busy || x.unread)) return true
              if (cfg.createdDays && now - (x.created ?? NaN) > cfg.createdDays * DAY_MS) return false
              if (cfg.updatedDays && now - (x.updated ?? NaN) > cfg.updatedDays * DAY_MS) return false
              return true
          })
}
function visible(rows: Row[], cfg: Config, now: number, status = false, order?: string[]) {
    return eligible(rows, cfg, now, status, false, order).slice(0, cfg.maxRows)
}
function search(snap: Snapshot, q: Search) {
    const active = snap.sessions.find((x) => x.id === snap.active)
    if (q.scope === 1 && !hasProject(active?.projectId))
        return { rows: [], error: tr('search.noProject') }
    let re
    if (q.regex) {
        // 右边界参与回溯，避免短分支匹配后跳过同一起点的完整单词。
        const pattern = q.word && q.text ? '(?:' + q.text + ')(?![a-zA-Z0-9_])' : q.text
        try {
            re = new RegExp(pattern, q.cc ? 'g' : 'gi')
        } catch {
            return { rows: [], error: tr('search.invalid') }
        }
    }
    const fold = (s: string) => (q.cc ? s : s.toLowerCase())
    const needle = fold(q.text)
    const word = (c: string) =>
        !!c && 'ABCDEFGHIJKLMNOPQRSTUVWXYZabcdefghijklmnopqrstuvwxyz0123456789_'.includes(c)
    const rows = []
    for (const x of snap.sessions) {
        if (
            x.hidden ||
            x.archived ||
            x.parentId ||
            (q.scope === 1 && x.projectId !== active?.projectId) ||
            (q.scope === 2 && hasProject(x.projectId))
        )
            continue
        const title = x.title || tr('session.new'),
            text = fold(title)
        let start = 0
        while (start <= text.length) {
            if (re) re.lastIndex = start
            const match = re ? re.exec(title) : null
            const i = re ? (match ? match.index : -1) : text.indexOf(needle, start)
            if (i < 0) break
            const end = i + (match ? match[0].length : needle.length)
            if (!q.word || !needle || (!word(title[i - 1]) && !word(title[end]))) {
                rows.push({ ...x, match: [i, end] })
                break
            }
            start = i + 1
        }
    }
    return { rows: rows.sort((a, b) => (b.updated || 0) - (a.updated || 0)) }
}

const UNITS = [DAY_MS, 3600000, 60000, 1000]
function nextClockDelay(sessions: SessionRow[], configs: Config[], now: number): number | null {
    if (!sessions.length) return null
    if (sessions.some((x) => x.busy) && configs.some((c) => c.duration)) return 1
    let best: number | null = null
    function consider(ms: number | undefined, cfg: Config) {
        if (ms == null || !Number.isFinite(ms)) return
        const diff = Math.max(0, now - ms)
        if (cfg.format >= 2) return
        if (cfg.format === 0 && diff > (cfg.relativeDays || 30) * DAY_MS) return
        let wait
        for (const size of UNITS) {
            if (diff >= size) {
                wait = (size - (diff % size)) / 1000 + 0.05
                break
            }
        }
        if (wait == null) wait = Math.max(0.05, (1000 - diff) / 1000 + 0.02)
        if (best == null || wait < best) best = wait
    }
    for (const cfg of configs) {
        if (!cfg.line) continue
        const fields: ('created' | 'updated')[] = []
        if (cfg.created) fields.push('created')
        if (cfg.updated) fields.push('updated')
        if (!fields.length) continue
        for (const x of sessions) for (const field of fields) consider(x[field], cfg)
    }
    return best
}
export { visible, eligible, search, elapsed, stamp, line, counts, sorts, formats, rank, nextClockDelay }
