import { tr, timestampLabel } from '../i18n/index'
import type { Config, SessionRow } from '../types/types'
import { FORMAT, LIMITS } from '../constants/options'

export const DAY_MS = 24 * 60 * 60 * 1000
const pad = (n: number) => (n < 10 ? '0' : '') + n

// Durations are elapsed milliseconds, independent of timezone.
// Unknown or invalid intervals should leave the duration slot empty.
function elapsed(ms: number) {
    if (!Number.isFinite(ms) || ms < 0) return ''
    const s = Math.floor(ms / 1000)
    return (s >= 3600 ? pad(Math.floor(s / 3600)) + ':' : '') + pad(Math.floor(s / 60) % 60) + ':' + pad(s % 60)
}

// The host gives UTC offsets in seconds. Shift the timestamp before
// ISO formatting so the date follows the requested local timezone.
function stamp(ms: number | undefined, now: number, cfg: Config, offset = 0) {
    if (ms == null || !Number.isFinite(ms)) return '—'
    const diff = Math.max(0, now - ms)
    if (!relativeTime(cfg, diff)) {
        const iso = new Date(ms + offset * 1000).toISOString()
        return cfg.format === FORMAT.DATE_TIME ? iso.slice(2, 16).replace('T', ' ') : iso.slice(0, 10)
    }
    for (const [size, unit] of UNITS) {
        if (diff >= size) return tr(unit, { count: Math.floor(diff / size) })
    }
    return tr('time.now')
}

// Resolve the offset separately for creation and update. The two
// timestamps may fall on opposite sides of a daylight saving change.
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

// Formatting and scheduling share the same descending unit table.
// The first matching unit sets both the label and its next visible change.
const UNITS = [
    [DAY_MS, 'ago.day'],
    [3600000, 'ago.hour'],
    [60000, 'ago.minute'],
    [1000, 'ago.second'],
] as const
function relativeTime(cfg: Config, diff: number) {
    return (
        cfg.format === FORMAT.RELATIVE ||
        (cfg.format === FORMAT.SMART && diff <= (cfg.relativeDays || LIMITS.relativeDays.default) * DAY_MS)
    )
}

// Return seconds until another paint can change visible text. A
// null delay lets idle windows stop scheduling clock updates.
function nextClockDelay(sessions: SessionRow[], configs: Config[], now: number, showDuration = true): number | null {
    if (!sessions.length) return null
    if (showDuration && sessions.some((x) => x.busy && x.pausedMs == null) && configs.some((c) => c.duration)) return 1
    let best: number | null = null
    function consider(ms: number | undefined, cfg: Config) {
        if (ms == null || !Number.isFinite(ms)) return
        const diff = Math.max(0, now - ms)
        if (!relativeTime(cfg, diff)) return
        let wait
        // Wake just after the unit boundary to avoid formatting the same
        // value twice when the host timer fires slightly early.
        for (const [size] of UNITS) {
            if (diff >= size) {
                wait = (size - (diff % size)) / 1000 + 0.05
                break
            }
        }
        if (wait == null) wait = Math.max(0.05, (1000 - diff) / 1000 + 0.02)
        // Smart formatting can switch to an absolute date before the next
        // whole unit. Schedule whichever transition comes first.
        if (cfg.format === FORMAT.SMART) {
            const end = ms + (cfg.relativeDays || LIMITS.relativeDays.default) * DAY_MS
            wait = Math.min(wait, (end - now) / 1000 + 0.05)
        }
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
export { elapsed, stamp, line, nextClockDelay }
