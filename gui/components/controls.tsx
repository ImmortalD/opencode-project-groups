import { reorder, toggle } from '../core/preferences'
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

function movable<T extends string>(group: string, keys: T[], key: T, node: UiNode, save: (keys: T[]) => void) {
  function move(delta: number) {
    const i = keys.indexOf(key)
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
