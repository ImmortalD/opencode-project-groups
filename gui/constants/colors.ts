import type { SummaryKey } from './groups'

// Shared defaults for newly configured counters. Migration compares
// saved values against historical palettes before using these colors.
export const SUMMARY_COLORS: Record<SummaryKey, string> = {
    running: '#34c759',
    unread: '#218732',
    pending: '#f59e0b',
    error: '#f43f5e',
    input: '#a855f7',
    projects: '#009c99',
    sessions: '#3067eb',
}

// Projects override only the states whose colors differ. A change
// to a shared color therefore reaches both palettes.
export const PROJECT_SUMMARY_COLORS = {
    ...SUMMARY_COLORS,
    pending: '#f58000',
    error: '#ff174d',
    input: '#941aff',
}
export const COUNT_TEXT_COLOR = '#737984'
export const QUESTION_NUMBER_COLOR = '#345BD7'
