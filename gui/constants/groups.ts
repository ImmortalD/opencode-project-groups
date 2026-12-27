// 这些值同时是已保存配置中的键。分组、会话状态和数量汇总各有独立的取值范围。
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
export const PRIORITIES = [STATUS.RUNNING, STATUS.UNREAD, STATUS.INPUT] as const
export type Priority = (typeof PRIORITIES)[number]
export const isPriority = (key: string): key is Priority => PRIORITIES.some((value) => value === key)
export const isStatus = (key: string): key is Status => STATUSES.some((value) => value === key)

export const SUMMARY = { ...STATUS, PROJECTS: 'projects', SESSIONS: 'sessions' } as const
export type SummaryKey = (typeof SUMMARY)[keyof typeof SUMMARY]
// 早期版本用圆点表示状态，图标开关继续沿用 dot，避免重写用户的部件顺序。
export const PART = { ICON: 'dot', NUMBER: 'number', TEXT: 'text' } as const
export type SummaryPart = (typeof PART)[keyof typeof PART]
export const PARTS = Object.values(PART)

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
