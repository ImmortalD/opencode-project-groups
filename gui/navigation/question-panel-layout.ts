import { ROW_GAP } from '../constants/metrics'
import { clamp } from '../core/values'

// Keep the controls below the top resize strip and leave room
// for all eight buttons even at the narrowest width.
const PANEL = { width: 340, minWidth: 276, minHeight: 112, margin: 8, inset: 6, edge: 5, corner: 10 }
const ROW = 30
const BUTTON = 26
const BORDER = 1
const MAX_INITIAL_ROWS = 11
const TOP_INSET = PANEL.edge - BORDER
const HEADER_HEIGHT = BUTTON + 2 * ROW_GAP
const CHROME = HEADER_HEIGHT + TOP_INSET + PANEL.inset + 2 * BORDER
type Rect = { left: number; top: number; width: number; height: number }
const initialHeight = (count: number) =>
  Math.max(PANEL.minHeight, CHROME + Math.min(MAX_INITIAL_ROWS, count) * (ROW + ROW_GAP) - ROW_GAP)

// The immutable start rectangle is shared across redraws: Desktop
// reports cumulative drag deltas, including on the release event.
function adjust(start: Rect, edge: string, dx: number, dy: number, width: number, height: number): Rect {
  const { margin, minWidth, minHeight } = PANEL
  const w = Math.min(start.width, width - 2 * margin)
  const h = Math.min(start.height, height - 2 * margin)
  const x = clamp(start.left, margin, width - w - margin)
  const y = clamp(start.top, margin, height - h - margin)
  if (!edge)
    return {
      left: clamp(x + dx, margin, width - w - margin),
      top: clamp(y + dy, margin, height - h - margin),
      width: w,
      height: h,
    }
  // Moving a leading edge changes the origin as well as the extent.
  const left = edge.includes('w') ? clamp(x + dx, margin, x + w - minWidth) : x
  const top = edge.includes('n') ? clamp(y + dy, margin, y + h - minHeight) : y
  const right = edge.includes('e') ? clamp(x + w + dx, x + minWidth, width - margin) : x + w
  const bottom = edge.includes('s') ? clamp(y + h + dy, y + minHeight, height - margin) : y + h
  return { left, top, width: right - left, height: bottom - top }
}

export { initialHeight, adjust, type Rect, ROW, PANEL, BUTTON, BORDER, CHROME, HEADER_HEIGHT, TOP_INSET }
