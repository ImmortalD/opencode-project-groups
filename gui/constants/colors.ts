import type { SummaryKey } from './groups'

export const SUMMARY_COLORS: Record<SummaryKey, string> = {
    running: '#34c759',
    unread: '#218732',
    pending: '#f59e0b',
    error: '#f43f5e',
    input: '#a855f7',
    projects: '#009c99',
    sessions: '#3067eb',
}
export const PROJECT_SUMMARY_COLORS = {
    ...SUMMARY_COLORS,
    pending: '#f58000',
    error: '#ff174d',
    input: '#941aff',
}
export const COUNT_TEXT_COLOR = '#737984'
