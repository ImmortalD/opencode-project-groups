import {
    GROUP,
    PART,
    PARTS,
    STATUS,
    isStatus,
    type Group,
    type SummaryKey,
    type SummaryPart,
} from '../constants/groups'
import { PROJECT_SUMMARY_COLORS, SUMMARY_COLORS } from '../constants/colors'
import type { Config, SummaryField, Summary } from '../types/types'
import { valid } from './color'
import { isLegacyColor } from './migrations'
import { plainObject, uniqueStrings, type Raw } from './values'

// Rebuild the ordering independently of visibility. Hidden items
// keep their positions for the next time they are enabled.
function summaryOrder(saved: unknown, items: SummaryKey[]) {
    const order = uniqueStrings(saved).filter((key): key is SummaryKey => items.some((item) => item === key))
    // Insert only missing entries and preserve the user's relative
    // order. Keep Running and Unread together and place typing before totals.
    for (const key of items) {
        if (order.includes(key)) continue
        if (key === STATUS.UNREAD && order.includes(STATUS.RUNNING))
            order.splice(order.indexOf(STATUS.RUNNING) + 1, 0, key)
        else if (key === STATUS.RUNNING && order.includes(STATUS.UNREAD))
            order.splice(order.indexOf(STATUS.UNREAD), 0, key)
        else if (key === STATUS.INPUT) {
            const count = order.findIndex((item) => !isStatus(item))
            order.splice(count < 0 ? order.length : count, 0, key)
        } else order.push(key)
    }
    return order
}

function summaryParts(saved: unknown, key: SummaryKey, badge: boolean, version: number): SummaryPart[] {
    if (!Array.isArray(saved)) return PARTS.slice()
    // Version seven added icons to counts. Only upgrade the exact
    // previous default sequence so custom orders and empty selections survive.
    if (version < 7 && !isStatus(key) && saved.length === 2 && saved[0] === PART.NUMBER && saved[1] === PART.TEXT)
        return PARTS.slice()
    const parts = badge ? saved.map((value) => (value === 'icon' ? PART.ICON : value)) : saved
    return uniqueStrings(parts).filter((value): value is SummaryPart => PARTS.some((part) => part === value))
}

// Resolve visibility, part order and color independently for each
// metric. Header and project settings can share a metric without
// sharing overrides.
export function summaryConfig<K extends SummaryField>(
    raw: Raw,
    field: K,
    items: SummaryKey[],
    group: Group,
    version: number,
): Summary<K> {
    const defaults = group === GROUP.PROJECTS ? PROJECT_SUMMARY_COLORS : SUMMARY_COLORS
    const savedShown = plainObject(raw[field + 'Shown'])
    const savedParts = plainObject(raw[field + 'Parts'])
    const savedColors = plainObject(raw[field + 'DotColors'])
    const shown: Record<string, boolean> = {}
    const parts: Record<string, SummaryPart[]> = {}
    const colors: Record<string, string> = {}
    for (const key of items) {
        const badge = key === STATUS.UNREAD && group !== GROUP.UNREAD
        const hidden = badge && group === GROUP.CHATS
        // Older versions stored the unread badge under different names on
        // project rows and group headers. Prefer the newer per-item value
        // whenever present.
        const legacy = field === 'projectSummary' ? 'itemUnread' : 'unread'
        const oldColor = hidden ? raw.color : raw[legacy + 'Color']
        const color = savedColors[key] ?? (badge ? oldColor : undefined)
        shown[key] = typeof savedShown[key] === 'boolean' ? savedShown[key] : !hidden
        parts[key] = summaryParts(savedParts[key] ?? (badge ? raw[legacy] : undefined), key, badge, version)
        colors[key] = valid(color) && !isLegacyColor(version, group, key, color) ? color : defaults[key]
    }
    // Keep flat preference keys such as headerSummaryParts so existing
    // installations can read the saved layout.
    return {
        [field]: summaryOrder(raw[field], items),
        [field + 'Shown']: shown,
        [field + 'Parts']: parts,
        [field + 'DotColors']: colors,
    } as Summary<K>
}

// Present the flat fields as a common view for rendering and
// editing. Project-specific fields may be absent on other groups.
export function readSummary(config: Config, field: SummaryField) {
    return {
        order: config[field] ?? [],
        shown: config[`${field}Shown`] ?? {},
        parts: config[`${field}Parts`] ?? {},
        colors: config[`${field}DotColors`] ?? {},
    }
}
