import { STATUS, SUMMARY, type SummaryKey } from '../constants/groups'
import { STATUS_SIZE } from '../constants/metrics'
import ui from '@opencode/ui'

// Layout estimates and the rendered icon must use identical
// dimensions or compact headers will truncate too early.
export function indicatorSize(k: SummaryKey) {
  return k === STATUS.RUNNING ? STATUS_SIZE.RUNNING : STATUS_SIZE.NORMAL
}
const summaryPaths: Record<string, string> = {
  projects: 'M12 2L22 7.5L12 13L2 7.5Z M2 12L12 17.5L22 12 M2 16.5L12 22L22 16.5',
  sessions:
    'M5 17Q2 14.6 2 11C2 6 6.4 2.5 12 2.5S22 6 22 11S17.6 19.5 12 19.5Q10 19.5 8 19L3 21Z' +
    [7.5, 12, 16.5].map((x) => ` M${x - 1.35} 11a1.35 1.35 0 1 0 2.7 0a1.35 1.35 0 1 0-2.7 0`).join(''),
  unread:
    'M2 7Q2 5 5 5H13Q13 8 15 9.5L12 12L2 5.8Z M2 8.5L11 14.2Q12 15 13 14.2L17 11Q20 12 22 10V17Q22 20 19 20H5Q2 20 2 17Z',
}

// The same artwork appears on session rows and in counters.
// Animation is opt-in at the call site so static previews remain possible.
export function indicator(k: SummaryKey, ink: string, animateRunning = false) {
  const color = ink === 'text-weak' ? ink : ui.hex(ink)
  const size = indicatorSize(k)
  if (k === STATUS.RUNNING) {
    // R15 animates only its outer ring. The static asset has no
    // animation nodes. Desktop 2.6.7 needs a plugin-qualified icon name
    // or it shows the default folder.
    return (
      <icon size={size} color={color}>
        {animateRunning ? 'session-manager:running-ripple' : 'session-manager:running-static'}
      </icon>
    )
  }
  // Most indicators fit a single path. The unread envelope also needs
  // a separate circular badge in the same coordinate space.
  if (summaryPaths[k]) {
    const shapes: UiCanvasProps['shapes'] =
      k === SUMMARY.PROJECTS
        ? [{ kind: 'path', d: summaryPaths[k], stroke: color, strokeWidth: 1.8, cap: 'round', join: 'round' }]
        : [{ kind: 'path', d: summaryPaths[k], fill: color, fillRule: 'evenodd' }]
    if (k === STATUS.UNREAD) shapes.push({ kind: 'circle', center: [19, 5], radius: 3.5, fill: color })
    return <canvas w={size} h={size} viewBox={[24, 24]} shapes={shapes} />
  }
  if (k === STATUS.INPUT) {
    const d = 'M12 20h9 M16.5 3.5a2.12 2.12 0 0 1 3 3L7 19l-4 1 1-4Z'
    return (
      <canvas
        w={size}
        h={size}
        viewBox={[24, 24]}
        shapes={[{ kind: 'path', d, stroke: color, strokeWidth: 1.25, cap: 'round', join: 'round' }]}
      />
    )
  }
  const d =
    k === STATUS.PENDING
      ? 'M6 9 C6 1 18 1 18 9 C18 14 21 16 21 16 L3 16 C3 16 6 14 6 9 Z M10 20 Q12 22 14 20'
      : 'M9 9 L15 15 M15 9 L9 15'
  const shapes: UiCanvasProps['shapes'] = [{ kind: 'path', d, stroke: color, strokeWidth: 2 }]
  if (k === STATUS.ERROR)
    shapes.push({ kind: 'circle', center: [12, 12], radius: 10, stroke: color, strokeWidth: 2 })
  return <canvas w={size} h={size} viewBox={[24, 24]} shapes={shapes} />
}
