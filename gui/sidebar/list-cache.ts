import { decorate, groups } from '../core/groups'
import { ordered } from '../core/ordering'
import { counts, search } from '../core/query'
import type { Preferences, Row, Search, Snapshot } from '../types/types'

// 每个窗口只保留当前查询的数据。时间、分页、拖动和点击回调仍由当次渲染生成。
function build(source: Snapshot, preferences: Preferences, filter: string, query: Search | null) {
    const snap = decorate(source, preferences)
    const result = query ? search(snap, query) : null
    const g = groups(result ? { ...snap, sessions: result.rows } : snap)
    if (result || !preferences.config.projects.showEmptyProjects)
        g.projects = g.projects.filter((x) => x.children.length)
    const projects = ordered(g.projects, preferences.orders[snap.server ?? ''])
    const summaries = new Map<Row[], ReturnType<typeof counts>>()
    function totals(rows: Row[], size?: number) {
        const saved = summaries.get(rows)
        const value = saved ?? counts(rows)
        if (!saved) summaries.set(rows, value)
        // 项目组与最近组共用 rows，但项目组还需要计入空项目。
        return size == null ? value : { ...value, projects: size }
    }
    return { source, preferences, filter, snap, result, g, projects, totals }
}

export function listCache() {
    let current: ReturnType<typeof build> | undefined
    let sorted = new Map<Row[], Row[]>()
    const expiry = { at: Infinity }
    let previousTime = -Infinity
    return (source: Snapshot, preferences: Preferences, filter: string, query: Search | null, now: number) => {
        const rebuild = !current || current.source !== source || current.preferences !== preferences ||
            current.filter !== filter
        if (rebuild) current = build(source, preferences, filter, query)
        if (rebuild || now >= expiry.at || now < previousTime) {
            sorted = new Map()
            expiry.at = Infinity
        }
        previousTime = now
        return { ...current!, sorted, expiry }
    }
}
