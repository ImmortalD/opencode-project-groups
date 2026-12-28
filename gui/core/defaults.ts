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

// Boolean defaults also define the fields checked after merging raw
// settings. Explicit false values must survive this step.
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

// Build a complete group configuration for both fresh installs and
// upgrades. Read legacy fields before replacing them with the
// current summary format.
export function defaults(group: Group, saved: Raw = {}, version = DEFAULTS_VERSION): Config {
    const raw = migrateDefaults(group, saved, version)
    const items = headerItems(group)
    const statusGroup = isStatusGroup(group)
    const selected = raw.sessionStatuses
    // The old header order lacked a typing entry. Use that absence to
    // enable typing once, then respect later choices in the saved status list.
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
        // Running and Unread already select by state. Applying another
        // priority pass or an age limit could bury items that still need attention.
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
    // A project header counts across all projects. Its child rows have
    // an independent summary and only count sessions in that project.
    if (group === GROUP.PROJECTS) {
        config.showEmptyProjects = raw.showEmptyProjects === true
        Object.assign(
            config,
            summaryConfig(raw, 'projectSummary', [...STATUSES, SUMMARY.SESSIONS], group, version),
        )
    }
    // Keep the old badge fields until both summaries have consumed
    // them. Removing them earlier loses unread styling on the first upgrade.
    for (const old of ['sessionColor', 'color', 'mark', 'showRead']) delete config[old]
    for (const field of ['unread', 'itemUnread']) {
        delete config[field]
        delete config[field + 'Color']
        delete config[field + 'Zero']
    }
    return config
}
