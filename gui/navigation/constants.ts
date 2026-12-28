// Logical pixels for the Desktop 2.6.7 fallback layout. Hosts with
// Layout.Bounds provide the actual rectangles instead of relying on
// these estimates.
export const RESIZE_HANDLE = 8
export const SECTION_INSET = 11
export const DEFAULT_SIDEBAR = 240
export const MIN_SIDEBAR = 136
export const MAX_SIDEBAR = 640

// The legacy split calculation starts with the full window width.
// Subtract all three handles before dividing the remainder between
// chat and review.
export const SPLIT_INSETS = 3 * RESIZE_HANDLE
export const MIN_REVIEW = 320
export const DEFAULT_REVIEW = 480
export const MIN_CHAT = 400
export const DEFAULT_CHAT_FLOOR = 450
export const DEFAULT_CHAT = 600

// During a drag Desktop reports widths in buckets. After release
// sample in tenths of a pixel and tolerate slightly more than half
// a step of rounding error.
export const RESIZE_BUCKET = 32
export const SAMPLE_STEP = 0.1
export const WIDTH_EPSILON = 0.06

export const RAIL_WIDTH = 72

// Without a measured composer, keep the margins of the empty
// composer layout along the left edge of the conversation.
export const LEGACY_RAIL_INSETS = { top: 94, bottom: 150 } as const

// Scale the current question and its nearest neighbors by distance.
// The settings preview shares these factors with the live rail.
export const RAIL_SCALES = [2.6, 1.85, 1.4, 1.15] as const
