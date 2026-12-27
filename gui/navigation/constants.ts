// Desktop 2.6.7 的旧布局参数，单位为逻辑像素。支持 Layout.Bounds 的宿主直接提供矩形。
export const RESIZE_HANDLE = 8
export const SECTION_INSET = 11
export const DEFAULT_SIDEBAR = 240
export const MIN_SIDEBAR = 136
export const MAX_SIDEBAR = 640
export const SPLIT_INSETS = 3 * RESIZE_HANDLE
export const MIN_REVIEW = 320
export const DEFAULT_REVIEW = 480
export const MIN_CHAT = 400
export const DEFAULT_CHAT_FLOOR = 450
export const DEFAULT_CHAT = 600
// 拖动时宿主只报告分档宽度；松手后以 0.1 px 采样，容差略大于半个步长。
export const RESIZE_BUCKET = 32
export const SAMPLE_STEP = 0.1
export const WIDTH_EPSILON = 0.06

export const RAIL_WIDTH = 72
// 无法测量输入区时，导航放在正文左侧，沿用空输入框时的上下留白。
export const LEGACY_RAIL_INSETS = { top: 94, bottom: 150 } as const
// 从当前提问向相邻提问逐级缩短，设置预览和实际横杆共用。
export const RAIL_SCALES = [2.6, 1.85, 1.4, 1.15] as const
