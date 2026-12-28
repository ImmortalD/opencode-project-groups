import { GROUP, PART, PRIORITIES, isStatusGroup, type Group, type SummaryKey } from '../constants/groups'
import { isObject, type Raw } from './values'

export const DEFAULTS_VERSION = 8

// These are snapshots of released palettes with inclusive version
// ranges. A matching HEX value outside its original group or
// release is a user choice.
interface PaletteHistory {
    first: number
    last: number
    colors: readonly string[]
    projects?: readonly string[]
    unreadGroup?: readonly string[]
}
const countHistory = [{ first: 1, last: 7, colors: ['#737984'] }]
const history: Record<SummaryKey, PaletteHistory[]> = {
    running: [
        { first: 1, last: 2, colors: ['#67c23a', '#06b6d4'] },
        { first: 3, last: 3, colors: ['#10b981'], projects: ['#00ad76'] },
        { first: 4, last: 4, colors: ['#009537'] },
        { first: 5, last: 5, colors: ['#009f90'] },
    ],
    unread: [
        // Unread formerly used its status color for the group and a
        // separate badge color elsewhere.
        { first: 1, last: 2, colors: ['#347fea'], unreadGroup: ['#f59e0b'] },
        { first: 3, last: 7, colors: ['#3b82f6'], projects: ['#1664ff'] },
    ],
    pending: [{ first: 1, last: 2, colors: ['#f97316'] }],
    error: [{ first: 1, last: 2, colors: ['#ef4444'] }],
    input: [{ first: 1, last: 2, colors: ['#8b5cf6'] }],
    projects: countHistory,
    sessions: countHistory,
}

// Match the group override before the general palette. Otherwise a
// custom project color equal to a different group's default would
// be overwritten.
export function isLegacyColor(version: number, group: Group, key: SummaryKey, color: string) {
    const entry = history[key].find(({ first, last }) => first <= version && version <= last)
    if (!entry) return false
    const override =
        group === GROUP.PROJECTS ? entry.projects : group === GROUP.UNREAD ? entry.unreadGroup : undefined
    return (override ?? entry.colors).includes(color.toLowerCase())
}

export function migrateDefaults(group: Group, raw: Raw, version: number): Raw {
    if (version >= 2) return raw
    // Fill empty choices only for version one. Later versions use an
    // empty array to record an explicit opt-out.
    const next = { ...raw }
    if (!isStatusGroup(group) && Array.isArray(raw.priority) && !raw.priority.length)
        next.priority = PRIORITIES.slice()
    // Both header and project rows used the old two-part badge. Append
    // the missing label without disturbing the order of the existing parts.
    for (const field of ['headerSummaryParts', 'projectSummaryParts']) {
        const map = raw[field]
        if (!isObject(map)) continue
        const parts = map.unread
        if (
            Array.isArray(parts) &&
            parts.includes(PART.ICON) &&
            parts.includes(PART.NUMBER) &&
            !parts.includes(PART.TEXT)
        )
            next[field] = { ...map, unread: [...parts, PART.TEXT] }
    }
    return next
}
