import { tr } from '../i18n/index'
import type { Config, Row, SessionRow, Snapshot, Search } from '../types/types'
import { hasProject } from './groups'
import { STATUSES } from '../constants/groups'
import { FORMAT, SORT, SCOPE } from '../constants/options'
import { hasStatus } from './status'
import { rank } from './ordering'
import { DAY_MS, elapsed, stamp, line, nextClockDelay } from './time'

// Resolve menu labels at render time so both settings entry points
// follow the current language.
const sorts = (): [Config['sort'], string][] => [
    [SORT.CREATED_ASC, tr('sort.createdAsc')],
    [SORT.CREATED_DESC, tr('sort.createdDesc')],
    [SORT.UPDATED_ASC, tr('sort.updatedAsc')],
    [SORT.UPDATED_DESC, tr('sort.updatedDesc')],
]
const formats = (): [Config['format'], string][] => [
    [FORMAT.SMART, tr('time.smart')],
    [FORMAT.RELATIVE, tr('time.relative')],
    [FORMAT.DATE, tr('time.date')],
    [FORMAT.DATE_TIME, tr('time.dateTime')],
]

// States overlap: one session can contribute to several counters.
// Use the caller's project total when empty projects are included.
function counts(rows: SessionRow[], projects?: number) {
    const ids = new Set(),
        result = { sessions: rows.length, running: 0, unread: 0, pending: 0, error: 0, input: 0 }
    for (const x of rows) {
        if (hasProject(x.projectId)) ids.add(x.projectId)
        for (const key of STATUSES) if (hasStatus(x, key)) result[key]++
    }
    return { ...result, projects: projects ?? ids.size }
}
const SORT_RULES = {
    [SORT.CREATED_ASC]: { field: 'created', direction: 1 },
    [SORT.CREATED_DESC]: { field: 'created', direction: -1 },
    [SORT.UPDATED_ASC]: { field: 'updated', direction: 1 },
    [SORT.UPDATED_DESC]: { field: 'updated', direction: -1 },
} as const

// Return the full eligible sequence before paging. The optional
// expiry object collects the earliest time any participating list
// needs a fresh pass.
function eligible(rows: Row[], cfg: Config, now: number, status = false, all = false, order?: string[],
    expiry?: { at: number }) {
    const { field, direction } = SORT_RULES[cfg.sort]
    const index = order?.length ? new Map(order.map((k, i) => [k, i])) : null
    // Search and manual reordering need the full list. Ordinary views
    // can discard expired rows before sorting.
    const candidates =
        all || status || (!cfg.createdDays && !cfg.updatedDays)
            ? rows
            : rows.filter((row) => {
                  if (cfg.keep && (row.pin || row.busy || row.unread)) return true
                  // Both date limits must hold. Keep the exact cutoff and expire on
                  // the next millisecond, including candidates beyond the current page.
                  const end = Math.min(
                      cfg.createdDays && Number.isFinite(row.created) ? row.created! + cfg.createdDays * DAY_MS : Infinity,
                      cfg.updatedDays && Number.isFinite(row.updated) ? row.updated! + cfg.updatedDays * DAY_MS : Infinity,
                  )
                  if (now > end) return false
                  if (expiry) expiry.at = Math.min(expiry.at, Math.floor(end) + 1)
                  return true
              })
    // Compute comparison keys once per candidate. The same session can
    // have different priorities and manual positions in another group.
    const prioritize = !status && cfg.priority.length > 0
    return candidates
        .map((row) => ({
            row,
            pinned: Number(!!row.pin),
            priority: prioritize ? rank(row, cfg) : 0,
            // An unplaced draft starts ahead of saved positions. Other
            // newcomers follow the stored sequence until the user moves them.
            position: index ? (index.get(row.key) ?? (row.draftTab ? -1 : index.size)) : 0,
            time: row[field] || 0,
        }))
        .sort(
            (a, b) =>
                b.pinned - a.pinned ||
                a.priority - b.priority ||
                a.position - b.position ||
                (a.time - b.time) * direction,
        )
        .map((entry) => entry.row)
}
function visible(rows: Row[], cfg: Config, now: number, status = false, order?: string[]) {
    return eligible(rows, cfg, now, status, false, order).slice(0, cfg.maxRows)
}

// Search the decorated snapshot once, before expanding matches into
// groups. An invalid scope or expression must yield no actionable rows.
function search(snap: Snapshot, q: Search) {
    const active = snap.sessions.find((x) => x.id === snap.active)
    if (q.scope === SCOPE.CURRENT_PROJECT && !hasProject(active?.projectId))
        return { rows: [], error: tr('search.noProject') }
    let re
    if (q.regex) {
        // Include the right boundary in regex backtracking so a short
        // alternative can yield to a longer whole word at the same offset.
        const pattern = q.word && q.text ? '(?:' + q.text + ')(?![a-zA-Z0-9_])' : q.text
        try {
            re = new RegExp(pattern, q.cc ? 'g' : 'gi')
        } catch {
            return { rows: [], error: tr('search.invalid') }
        }
    }
    const fold = (s: string) => (q.cc ? s : s.toLowerCase())
    const needle = fold(q.text)
    // Use the same ASCII word definition for literal and regex matches.
    // This also permits adjacent Chinese characters to act as boundaries.
    const word = (c: string) =>
        !!c && 'ABCDEFGHIJKLMNOPQRSTUVWXYZabcdefghijklmnopqrstuvwxyz0123456789_'.includes(c)
    const rows = []
    for (const x of snap.sessions) {
        if (
            x.hidden ||
            x.archived ||
            x.parentId ||
            (q.scope === SCOPE.CURRENT_PROJECT && x.projectId !== active?.projectId) ||
            (q.scope === SCOPE.NO_PROJECT && hasProject(x.projectId))
        )
            continue
        const title = x.title || tr('session.new'),
            text = fold(title)
        let start = 0
        while (start <= text.length) {
            // Reuse the expression across titles but reset its cursor for each
            // attempt. Keeping the full string preserves anchors and
            // lookbehind context.
            if (re) re.lastIndex = start
            const match = re ? re.exec(title) : null
            const i = re ? (match ? match.index : -1) : text.indexOf(needle, start)
            if (i < 0) break
            const end = i + (match ? match[0].length : needle.length)
            if (!q.word || !needle || (!word(title[i - 1]) && !word(title[end]))) {
                rows.push({ ...x, match: [i, end] })
                break
            }
            // Advance from the start of a rejected match to allow overlaps and
            // guarantee progress even for a zero-width match.
            start = i + 1
        }
    }
    return { rows: rows.sort((a, b) => (b.updated || 0) - (a.updated || 0)) }
}

export { DAY_MS, visible, eligible, search, elapsed, stamp, line, counts, sorts, formats, rank, nextClockDelay }
