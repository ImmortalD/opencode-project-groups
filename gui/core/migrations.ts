import { GROUP, PART, PRIORITIES, isStatusGroup, type Group, type SummaryKey } from '../constants/groups'
import { isObject, type Raw } from './values'

export const DEFAULTS_VERSION = 8

// 历史值是已发布版本的快照，不能引用当前主题色。版本区间两端均包含在内。
// 同一 HEX 出现在其他版本或其他分组时，按用户自选色保留。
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
        // 旧版未读组使用状态色，其他组使用独立的未读角标色。
        { first: 1, last: 2, colors: ['#347fea'], unreadGroup: ['#f59e0b'] },
        { first: 3, last: 7, colors: ['#3b82f6'], projects: ['#1664ff'] },
    ],
    pending: [{ first: 1, last: 2, colors: ['#f97316'] }],
    error: [{ first: 1, last: 2, colors: ['#ef4444'] }],
    input: [{ first: 1, last: 2, colors: ['#8b5cf6'] }],
    projects: countHistory,
    sessions: countHistory,
}

export function isLegacyColor(version: number, group: Group, key: SummaryKey, color: string) {
    const entry = history[key].find(({ first, last }) => first <= version && version <= last)
    if (!entry) return false
    const override =
        group === GROUP.PROJECTS ? entry.projects : group === GROUP.UNREAD ? entry.unreadGroup : undefined
    return (override ?? entry.colors).includes(color.toLowerCase())
}

export function migrateDefaults(group: Group, raw: Raw, version: number): Raw {
    if (version >= 2) return raw
    // 仅在 v1 升级时补选。之后的空数组表示用户主动关闭。
    const next = { ...raw }
    if (!isStatusGroup(group) && Array.isArray(raw.priority) && !raw.priority.length)
        next.priority = PRIORITIES.slice()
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
