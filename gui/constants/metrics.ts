// 侧栏没有同步文字测量接口。中文按全角、英文按平均半角估算，布局单位是逻辑像素。
export function textWidth(text: string, size: number) {
    let units = 0
    // Desktop 2.6.7 中 10 px 的 “Projects” 约占 39 px，标题字重略宽。
    for (const char of text) units += char.charCodeAt(0) < 128 ? 0.51 : 1
    return Math.ceil(units * size)
}

// 标题按钮和滚动区域共用这些尺寸，避免预估高度与实际布局不同。
export const TOOLBAR_HEIGHT = 32
export const BATCH_HEIGHT = 48
export const HEADER_HEIGHT = 36
export const ROW_GAP = 2
export const SESSION_HEIGHT = { SINGLE: 26, DOUBLE: 40 } as const
export const BADGE = { SIZE: 18, RADIUS: 5, PATTERN: 13, INITIAL: 12 } as const
export const SUMMARY_GAP = { NORMAL: 7, COMPACT: 3 } as const
export const STATUS_SIZE = { RUNNING: 13, NORMAL: 14 } as const
