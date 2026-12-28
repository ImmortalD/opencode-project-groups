import type { Group, Priority, Status, SummaryKey, SummaryPart } from '../constants/groups'
import type { ValueOf, SORT, FORMAT, ICON_RULE, SCOPE, PREVIEW } from '../constants/options'

// Derive service interfaces from their factories so consumers track
// API changes without maintaining parallel declarations.
export type Host = ReturnType<typeof import('../services/host').connect>
export type Store = ReturnType<typeof import('../core/preferences').preferences>
export type { Group }
export type Placement = 'before' | 'after'
export type LayoutObserver = ReturnType<typeof import('../navigation/geometry').observeLayout>
export type Point = { x: number; y: number }
export type Rect = Point & { width: number; height: number }
export type Bounds = Partial<Record<string, Rect>>

// Timestamps and durations use milliseconds. Missing timing fields
// mean the host has not established that boundary yet.
export interface Timing {
    busy?: boolean
    started?: number
    duration?: number
    unread?: boolean
    active?: boolean
}

// A row can represent an unsent tab. When draftTab is present, use
// it for tab operations and keep the synthetic id out of server requests.
export interface SessionRow extends Timing {
    draftTab?: string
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
    /** Elapsed time frozen by the main session's own wait. Child requests never freeze it. */
    pausedMs?: number
    error?: boolean
    input?: boolean
    hidden?: boolean
    pin?: boolean
    projectName?: string
    // Search offsets form a half-open range in the original title,
    // suitable for slicing the highlighted text.
    match?: number[]
}

// The sidebar key includes the server so selections and manual
// order cannot collide across servers with identical session IDs.
export type Row = SessionRow & { key: string }
export interface Project {
    id: string
    name?: string | null
    directory?: string | null
    sandboxes?: string[]
    serverId: string
}
export interface ProjectRow extends Project {
    key: string
    name: string
    children: Row[]
}

// A snapshot describes one server. Loading and error are
// independent of the arrays because local rows can remain useful
// during a refresh.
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

// Each summary owns four related fields: order, visibility, parts
// and color. Template keys preserve the flat storage schema.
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

// Manual flags capture the idle timestamp at the time of the edit.
// A later completion can release temporary overrides without
// affecting pins.
export interface Flag {
    draftTitle?: string
    pin?: boolean
    idle?: number
    closed?: boolean
    unread?: boolean
    hidden?: boolean
}

// Top-level group order lives in Preferences.order. This map holds
// project order per server and session order per list.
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
    nav: {
        show: boolean
        length: number
        gap: number
        preview: ValueOf<typeof PREVIEW>
        distance: number
        total: boolean
        numbers: boolean
        minimized: boolean
        numberColor: string
    }
    undo: null | { key: Group; value: Config; orders: Orders }
}

// Distinguish full resets from partial edits so the reducer can
// decide exactly when to create an undo snapshot.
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

// Virtual rows expose height before rendering. Clock metadata
// allows scheduling updates without mounting offscreen components.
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
