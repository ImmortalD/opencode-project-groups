// Desktop has no synchronous text measurement here. Estimate
// logical pixels using full widths for Chinese and average half
// widths for Latin text.
export function textWidth(text: string, size: number) {
    let units = 0
    // At 10 px, Desktop 2.6.7 renders Projects about 39 px wide. Allow
    // extra space for the heavier header font.
    for (const char of text) units += char.charCodeAt(0) < 128 ? 0.51 : 1
    return Math.ceil(units * size)
}

// Virtual list estimates and rendered controls must agree on these
// sizes or drag targets drift as more rows are added.
export const TOOLBAR_HEIGHT = 32
export const BATCH_HEIGHT = 20
export const HEADER_HEIGHT = 36
export const ROW_GAP = 2
export const SESSION_HEIGHT = { SINGLE: 26, DOUBLE: 40 } as const
export const BADGE = { SIZE: 18, RADIUS: 5, PATTERN: 13, INITIAL: 12 } as const
export const SUMMARY_GAP = { NORMAL: 7, COMPACT: 3 } as const
export const STATUS_SIZE = { RUNNING: 13, NORMAL: 14 } as const
