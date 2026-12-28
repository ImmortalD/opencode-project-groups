// Stored sort IDs start at one and format IDs at zero. Reordering
// menu entries must preserve the IDs already written to disk.
export const SORT = { CREATED_ASC: 1, CREATED_DESC: 2, UPDATED_ASC: 3, UPDATED_DESC: 4 } as const
export const FORMAT = { SMART: 0, RELATIVE: 1, DATE: 2, DATE_TIME: 3 } as const
export const SCOPE = { ALL: 0, CURRENT_PROJECT: 1, NO_PROJECT: 2 } as const
export const ICON_RULE = { INHERIT: 0, SHOW: 1, HIDE: 2 } as const
export const NAV_LENGTH = { SHORT: 12, STANDARD: 17, LONG: 22 } as const
export const NAV_GAP = { COMPACT: 7, STANDARD: 10, RELAXED: 14 } as const
export const PREVIEW = { ANSWER: 'qa', QUESTION: 'q', OFF: 'off' } as const
export type ValueOf<T> = T[keyof T]

// A zero filter disables the age limit. A negative rail distance is
// valid because the user can move the rail across the reference edge.
export const LIMITS = {
    maxRows: { min: 1, max: 9999, default: 5 },
    filterDays: { min: 0, max: 9999, default: 0 },
    relativeDays: { min: 1, max: 9999, default: 30 },
    distance: { min: -500, max: 999, default: 6 },
} as const

// Fall back to the normal default for malformed preferences.
// Clamping a corrupt page size to the maximum could mount
// thousands of rows.
export function integer(value: unknown, range: { min: number; max: number; default: number }) {
    return typeof value === 'number' && Number.isInteger(value) && value >= range.min && value <= range.max
        ? value
        : range.default
}

export function option<T extends string | number>(choices: Record<string, T>, value: unknown, fallback: T): T {
    return Object.values(choices).find((choice) => choice === value) ?? fallback
}
