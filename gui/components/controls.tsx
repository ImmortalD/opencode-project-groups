import { reorder, toggle } from '../core/ordering'

// The same outline appears on sessions and the question panel.
// A solid head communicates the pinned state without relying on color.
export function pinIcon(pinned?: boolean, size = 15) {
  const ink = pinned ? 'text-interactive' : 'text-weak'
  return (
    <canvas
      w={size}
      h={size}
      viewBox={[24, 24]}
      shapes={[
        {
          kind: 'path',
          d: 'M14 3 L21 10 L18 11 L14 15 L14 19 L5 10 L9 10 L13 6 Z',
          stroke: ink,
          strokeWidth: 1.7,
          fill: pinned ? ink : undefined,
        },
        { kind: 'path', d: 'M9.5 14.5 L3 21', stroke: ink, strokeWidth: 1.8 },
      ]}
    />
  )
}

// Common controls produce native nodes. Keep event ownership with
// callers so settings and sidebar actions can use different
// persistence rules.
const button = (
  text: string,
  onPress: () => unknown,
  props: Partial<UiButtonProps> & { revealOnHover?: boolean } = {},
) => <button text={text} onPress={onPress} variant="ghost" size="small" {...props} />
const weak = (text: unknown) => (
  <text size={11} color="text-weak" truncate={true}>
    {String(text)}
  </text>
)
const row = (...children: UiNode[]) => (
  <row gap={6} wrap={true} align="center">
    {children}
  </row>
)
const check = (text: string, checked: unknown, fn: (checked: boolean) => void) => (
  <checkbox text={text} checked={!!checked} onChange={(e) => fn(!!e.checked)} />
)

// Pass the selected value through to the caller. A cleared
// selection can arrive without a value and must leave the
// stored option alone.
const select = (
  label: string,
  items: [number | string, string][],
  value: number | string,
  fn: (value: string) => void,
  props: Partial<UiSelectProps> = {},
) => (
  <select
    label={label}
    value={String(value)}
    options={items.map(([id, label]) => ({ value: String(id), label }))}
    onChange={(e) => e.value != null && fn(e.value)}
    {...props}
  />
)

// Keyboard and pointer moves share the same insertion rules.
// Resolve the target in the complete order so disabled choices
// retain their relative positions.
function movable<T extends string>(group: string, keys: T[], key: T, node: UiNode, save: (keys: T[]) => void) {
  function move(delta: number) {
    const i = keys.indexOf(key)
    // Clamp moves at either end. Skipping a no-op also avoids a
    // preference write that would consume the reset undo slot.
    if (i < 0 || !delta) return
    const j = Math.max(0, Math.min(keys.length - 1, i + delta))
    if (i !== j) save(reorder(keys, key, keys[j], j < i ? 'before' : 'after'))
  }
  return (
    <frame
      key={'move-' + group + '-' + key}
      direction="row"
      focusable={true}
      keys={['alt+left', 'alt+right']}
      radius={6}
      onKey={(e) => move(e.keyName === 'alt+left' ? -1 : 1)}
    >
      <row
        key={'grip-' + group + '-' + key}
        cursor="grab"
        onDrag={(e) => {
          // Wait for release before saving. A small horizontal wobble while
          // clicking a checkbox should never reorder its neighbors.
          if (e.phase !== 'up' || e.cancelled || e.dx == null || Math.abs(e.dx) < 12) return
          const stride = group === 'settings-order' ? 62 : (e.width || 65) + 8
          move(Math.sign(e.dx) * Math.max(1, Math.round(Math.abs(e.dx) / stride)))
        }}
      >
        {node}
      </row>
    </frame>
  )
}
export { button, weak, row, check, select, toggle, movable }
