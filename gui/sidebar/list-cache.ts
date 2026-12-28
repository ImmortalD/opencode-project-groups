import { decorate, groups } from '../core/groups'
import { ordered } from '../core/ordering'
import { counts, search } from '../core/query'
import type { Preferences, Row, Search, Snapshot } from '../types/types'

// Reuse the same filter for display and batch revalidation. A
// confirmation must never bring a nonmatching session back into
// the operation.
export function filteredGroups(source: Snapshot, preferences: Preferences, query: Search | null) {
    const snap = decorate(source, preferences)
    const result = query ? search(snap, query) : null
    const g = groups(result ? { ...snap, sessions: result.rows } : snap)
    return { snap, result, g }
}

// Retain only the active query for this window. Time labels, page
// slices, drag positions and event handlers are rebuilt for each render.
function build(source: Snapshot, preferences: Preferences, filter: string, query: Search | null) {
    const { snap, result, g } = filteredGroups(source, preferences, query)
    const allProjects = ordered(g.projects, preferences.orders[snap.server ?? ''])
    // The empty-project option applies only during browsing. A search
    // result must have a matching child before it can expose a project header.
    const projects = result || !preferences.config.projects.showEmptyProjects
        ? allProjects.filter((x) => x.children.length)
        : allProjects
    const summaries = new Map<Row[], ReturnType<typeof counts>>()

    // Row arrays are stable for the lifetime of this grouping. Keying
    // by identity lets repeated header renders reuse totals without
    // scanning every session.
    function totals(rows: Row[], size?: number) {
        const saved = summaries.get(rows)
        const value = saved ?? counts(rows)
        if (!saved) summaries.set(rows, value)
        // Projects and Recent share the same rows. Only the Projects header
        // needs an explicit total that also includes empty projects.
        return size == null ? value : { ...value, projects: size }
    }
    return { source, preferences, filter, snap, result, g, projects, totals }
}

// Separate grouping from sorting because a date cutoff changes
// which rows qualify without changing the underlying group membership.
export function listCache() {
    let current: ReturnType<typeof build> | undefined
    let sorted = new Map<Row[], Row[]>()
    const expiry = { at: Infinity }
    let previousTime = -Infinity
    return (source: Snapshot, preferences: Preferences, filter: string, query: Search | null, now: number) => {
        // The serialized filter includes the match options and locale.
        // Comparing query object identity instead would rebuild the cache
        // on every clock tick.
        const rebuild = !current || current.source !== source || current.preferences !== preferences ||
            current.filter !== filter
        if (rebuild) current = build(source, preferences, filter, query)
        // Date filters can drop rows without a session update. A clock rollback
        // can also bring expired rows back before the next scheduled refresh.
        if (rebuild || now >= expiry.at || now < previousTime) {
            sorted = new Map()
            expiry.at = Infinity
        }
        previousTime = now
        return { ...current!, sorted, expiry }
    }
}
