import type { Group, Priority, Status, SummaryKey, SummaryPart } from '../constants/groups'
import type { ValueOf, SORT, FORMAT, ICON_RULE, SCOPE, PREVIEW } from '../constants/options'
export type Host = ReturnType<typeof import('../services/host').connect>
export type Store = ReturnType<typeof import('../core/preferences').preferences>
export type { Group }
export type Placement = 'before' | 'after'
export type LayoutObserver = ReturnType<typeof import('../navigation/geometry').observeLayout>
export type Point = { x: number; y: number }
export type Rect = Point & { width: number; height: number }
export type Bounds = Partial<Record<string, Rect>>
export interface Timing {
    busy?: boolean
    started?: number
    duration?: number
    unread?: boolean
    active?: boolean
}
export interface SessionRow extends Timing {
    id: string
    serverId: string
    title: string
    directory?: string | null
    projectId?: string | null
    parentId?: string | null
    status?: SessionStatus
    outcome?: string | null
    created?: number
    updated?: number
    idle?: number
    archived?: boolean
    pending?: boolean
    /** 仅主会话自身等待时存在；子代理的待处理提示不冻结主会话。 */
    pausedMs?: number
    error?: boolean
    input?: boolean
    hidden?: boolean
    pin?: boolean
    projectName?: string
    match?: number[]
}
export type Row = SessionRow & { key: string }
export interface Project {
    id: string
    name?: string | null
    directory?: string | null
    serverId: string
}
export interface ProjectRow extends Project {
    key: string
    name: string
    children: Row[]
}
export interface Snapshot {
    server: string | null
    projects: Project[]
    sessions: SessionRow[]
    active?: string | null
    loading: boolean
    error?: string
}
export type Groups = Record<Exclude<Group, 'projects'>, Row[]> & { projects: ProjectRow[] }
export type SummaryField = 'headerSummary' | 'projectSummary'
export type Summary<K extends SummaryField> = Record<K, SummaryKey[]> &
    Record<`${K}Shown`, Record<string, boolean>> &
    Record<`${K}Parts`, Record<string, SummaryPart[]>> &
    Record<`${K}DotColors`, Record<string, string>>
export interface Config extends Summary<'headerSummary'>, Partial<Summary<'projectSummary'>> {
    sort: ValueOf<typeof SORT>
    priority: Priority[]
    maxRows: number
    updatedDays: number
    createdDays: number
    keep: boolean
    duration: boolean
    unreadDuration: boolean
    line: boolean
    created: boolean
    updated: boolean
    reverse: boolean
    createdLabel: boolean
    updatedLabel: boolean
    format: ValueOf<typeof FORMAT>
    relativeDays: number
    sessionStatuses: Status[]
    showEmptyProjects?: boolean
}
export interface IconStyle {
    shape: number
    color: string
    rule: ValueOf<typeof ICON_RULE>
}
export interface Flag {
    pin?: boolean
    idle?: number
    closed?: boolean
    unread?: boolean
    hidden?: boolean
}
export type Orders = Record<string, string[]>
export interface Preferences {
    defaultsVersion: number
    config: Record<Group, Config>
    order: Group[]
    orderVersion: number
    orders: Orders
    hidden: Group[]
    folded: string[]
    icons: Record<string, Partial<IconStyle>>
    flags: Record<string, Flag>
    closedProjects: string[]
    initials: boolean
    hiddenDirectories: string[]
    hideNativeSessions: boolean
    animateRunning: boolean
    sidebarHeight?: number
    nav: { show: boolean; length: number; gap: number; preview: ValueOf<typeof PREVIEW>; distance: number }
    undo: null | { key: Group; value: Config; orders: Orders }
}
export type Action =
    | { undo: true }
    | { global: Partial<Preferences> }
    | { only: Group; reset: true; patch?: never }
    | { only: Group; patch: Partial<Config>; reset?: never }
    | { icon: string; value: Partial<IconStyle> }
export interface Search {
    scope: ValueOf<typeof SCOPE>
    text: string
    regex?: boolean
    cc?: boolean
    word?: boolean
}

export interface WindowMetrics {
    height: number
    sidebarWidth?: number
    sectionWidth?: number
}
export interface ListRow {
    key: string
    height: number
    clock?: { session: SessionRow; config: Config; group: Group }
    render: () => UiNode
}
export interface ScrollState {
    offset: number
    height: number
    step: (direction: number) => boolean
    moved: () => void
}
