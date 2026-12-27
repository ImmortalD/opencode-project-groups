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

function summaryOrder(saved: unknown, items: SummaryKey[]) {
    const order = uniqueStrings(saved).filter((key): key is SummaryKey => items.some((item) => item === key))
    // 只插入旧配置缺少的项；保留其余项目的手动顺序。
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
    // v7 给数量汇总增加图标，仅升级完全匹配旧默认的部件顺序。
    if (version < 7 && !isStatus(key) && saved.length === 2 && saved[0] === PART.NUMBER && saved[1] === PART.TEXT)
        return PARTS.slice()
    const parts = badge ? saved.map((value) => (value === 'icon' ? PART.ICON : value)) : saved
    return uniqueStrings(parts).filter((value): value is SummaryPart => PARTS.some((part) => part === value))
}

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
        const legacy = field === 'projectSummary' ? 'itemUnread' : 'unread'
        const oldColor = hidden ? raw.color : raw[legacy + 'Color']
        const color = savedColors[key] ?? (badge ? oldColor : undefined)
        shown[key] = typeof savedShown[key] === 'boolean' ? savedShown[key] : !hidden
        parts[key] = summaryParts(savedParts[key] ?? (badge ? raw[legacy] : undefined), key, badge, version)
        colors[key] = valid(color) && !isLegacyColor(version, group, key, color) ? color : defaults[key]
    }
    // 磁盘上使用 headerSummaryParts 等扁平键，保留现有格式。
    return {
        [field]: summaryOrder(raw[field], items),
        [field + 'Shown']: shown,
        [field + 'Parts']: parts,
        [field + 'DotColors']: colors,
    } as Summary<K>
}

export function readSummary(config: Config, field: SummaryField) {
    return {
        order: config[field] ?? [],
        shown: config[`${field}Shown`] ?? {},
        parts: config[`${field}Parts`] ?? {},
        colors: config[`${field}DotColors`] ?? {},
    }
}
