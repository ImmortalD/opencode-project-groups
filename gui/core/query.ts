import { tr } from '../i18n/index'
import type { Config, Row, SessionRow, Snapshot, Search } from '../types/types'
import { hasProject } from './groups'
import { STATUSES } from '../constants/groups'
import { FORMAT, SORT, SCOPE } from '../constants/options'
import { hasStatus } from './status'
import { rank } from './ordering'
import { DAY_MS, elapsed, stamp, line, nextClockDelay } from './time'
// 运行时读取翻译，切换语言后两个设置入口都能立即更新。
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
function eligible(rows: Row[], cfg: Config, now: number, status = false, all = false, order?: string[],
    expiry?: { at: number }) {
    const { field, direction } = SORT_RULES[cfg.sort]
    const index = order?.length ? new Map(order.map((k, i) => [k, i])) : null
    // 搜索和手动重排需要完整列表；普通列表先筛选，避免给已过期的会话排序。
    const candidates =
        all || status || (!cfg.createdDays && !cfg.updatedDays)
            ? rows
            : rows.filter((row) => {
                  if (cfg.keep && (row.pin || row.busy || row.unread)) return true
                  // 阈值当天仍保留，从下一毫秒起过期。分页外的候选行也参与计算。
                  const end = Math.min(
                      cfg.createdDays && Number.isFinite(row.created) ? row.created! + cfg.createdDays * DAY_MS : Infinity,
                      cfg.updatedDays && Number.isFinite(row.updated) ? row.updated! + cfg.updatedDays * DAY_MS : Infinity,
                  )
                  if (now > end) return false
                  if (expiry) expiry.at = Math.min(expiry.at, Math.floor(end) + 1)
                  return true
              })
    // 同一行会参与多次比较。只计算一次排序字段，不修改其他分组共享的会话对象。
    const prioritize = !status && cfg.priority.length > 0
    return candidates
        .map((row) => ({
            row,
            pinned: Number(!!row.pin),
            priority: prioritize ? rank(row, cfg) : 0,
            position: index ? (index.get(row.key) ?? index.size) : 0,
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
function search(snap: Snapshot, q: Search) {
    const active = snap.sessions.find((x) => x.id === snap.active)
    if (q.scope === SCOPE.CURRENT_PROJECT && !hasProject(active?.projectId))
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
            (q.scope === SCOPE.CURRENT_PROJECT && x.projectId !== active?.projectId) ||
            (q.scope === SCOPE.NO_PROJECT && hasProject(x.projectId))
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

export { DAY_MS, visible, eligible, search, elapsed, stamp, line, counts, sorts, formats, rank, nextClockDelay }
