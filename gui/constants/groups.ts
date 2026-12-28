// These strings double as preference keys. A group controls
// membership, a status describes one row, and a summary may also
// count projects or sessions.
export const GROUP = {
    RUNNING: 'running',
    UNREAD: 'unread',
    PROJECTS: 'projects',
    RECENT: 'recent',
    CHATS: 'chats',
} as const
export type Group = (typeof GROUP)[keyof typeof GROUP]
export const GROUPS = Object.values(GROUP)
export const isStatusGroup = (key: string) => key === GROUP.RUNNING || key === GROUP.UNREAD

export const STATUS = {
    RUNNING: 'running',
    UNREAD: 'unread',
    PENDING: 'pending',
    ERROR: 'error',
    INPUT: 'input',
} as const
export type Status = (typeof STATUS)[keyof typeof STATUS]
export const STATUSES = Object.values(STATUS)

// Only these statuses can move a row ahead of its peers. Their
// declaration order is the default precedence for new groups.
export const PRIORITIES = [STATUS.RUNNING, STATUS.UNREAD, STATUS.INPUT] as const
export type Priority = (typeof PRIORITIES)[number]
export const isPriority = (key: string): key is Priority => PRIORITIES.some((value) => value === key)
export const isStatus = (key: string): key is Status => STATUSES.some((value) => value === key)

export const SUMMARY = { ...STATUS, PROJECTS: 'projects', SESSIONS: 'sessions' } as const
export type SummaryKey = (typeof SUMMARY)[keyof typeof SUMMARY]

// The first version rendered a dot. Keep its stored name so
// switching to icons preserves custom part order.
export const PART = { ICON: 'dot', NUMBER: 'number', TEXT: 'text' } as const
export type SummaryPart = (typeof PART)[keyof typeof PART]
export const PARTS = Object.values(PART)

// This list defines both the initial header order and the set of
// choices accepted when restoring settings. Chats have no parent
// projects to count.
export function headerItems(group: Group): SummaryKey[] {
    switch (group) {
        case GROUP.RUNNING:
            return [STATUS.RUNNING, SUMMARY.PROJECTS]
        case GROUP.UNREAD:
            return [...STATUSES.filter((key) => key !== STATUS.RUNNING), SUMMARY.PROJECTS]
        case GROUP.CHATS:
            return [...STATUSES, SUMMARY.SESSIONS]
        default:
            return [...STATUSES, SUMMARY.PROJECTS, SUMMARY.SESSIONS]
    }
}
