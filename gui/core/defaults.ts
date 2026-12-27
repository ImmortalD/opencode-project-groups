import {
    GROUP,
    PRIORITIES,
    STATUS,
    STATUSES,
    SUMMARY,
    headerItems,
    isPriority,
    isStatus,
    isStatusGroup,
} from '../constants/groups'
import { FORMAT, LIMITS, SORT, integer, option } from '../constants/options'
import type { Config, Group } from '../types/types'
import { DEFAULTS_VERSION, migrateDefaults } from './migrations'
import { summaryConfig } from './summary'
import { uniqueStrings, type Raw } from './values'

const switches = {
    keep: true,
    duration: true,
    unreadDuration: true,
    line: true,
    created: true,
    updated: true,
    reverse: false,
    createdLabel: true,
    updatedLabel: true,
}

export function defaults(group: Group, saved: Raw = {}, version = DEFAULTS_VERSION): Config {
    const raw = migrateDefaults(group, saved, version)
    const items = headerItems(group)
    const statusGroup = isStatusGroup(group)
    const selected = raw.sessionStatuses
    // 旧配置没有「正在输入」的勾选记录。首次升级补选，之后以用户保存的列表为准。
    const missingInput = !Array.isArray(raw.headerSummary) || !raw.headerSummary.includes(STATUS.INPUT)
    const sessionStatuses = items.filter(isStatus).filter((key) => {
        if (!Array.isArray(selected)) return raw.mark !== '' || key !== STATUS.UNREAD
        return selected.includes(key) || (key === STATUS.INPUT && missingInput)
    })
    const config: Config & Raw = {
        ...switches,
        ...raw,
        ...summaryConfig(raw, 'headerSummary', items, group, version),
        sessionStatuses,
        priority: statusGroup ? [] : uniqueStrings(raw.priority ?? PRIORITIES).filter(isPriority),
        sort: option(SORT, raw.sort, SORT.UPDATED_DESC),
        format: option(FORMAT, raw.format, FORMAT.SMART),
        maxRows: integer(raw.maxRows, LIMITS.maxRows),
        relativeDays: integer(raw.relativeDays, LIMITS.relativeDays),
        createdDays: statusGroup ? 0 : integer(raw.createdDays, LIMITS.filterDays),
        updatedDays: statusGroup ? 0 : integer(raw.updatedDays, LIMITS.filterDays),
    }
    for (const key of Object.keys(switches) as (keyof typeof switches)[])
        if (typeof config[key] !== 'boolean') config[key] = switches[key]
    if (statusGroup) config.keep = true
    if (group === GROUP.PROJECTS) {
        config.showEmptyProjects = raw.showEmptyProjects === true
        Object.assign(
            config,
            summaryConfig(raw, 'projectSummary', [...STATUSES, SUMMARY.SESSIONS], group, version),
        )
    }
    // 必须先读取旧字段构造汇总，再清理它们；否则第一次升级会丢失未读角标设置。
    for (const old of ['sessionColor', 'color', 'mark', 'showRead']) delete config[old]
    for (const field of ['unread', 'itemUnread']) {
        delete config[field]
        delete config[field + 'Color']
        delete config[field + 'Zero']
    }
    return config
}
