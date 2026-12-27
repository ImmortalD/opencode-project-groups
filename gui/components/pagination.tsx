import { tr } from '../i18n/index'

export const pageHeight = 24
export function loadRow(
  shown: number,
  total: number,
  size: number,
  change: (n: number) => void,
  pl = 0,
  disabled = false,
) {
  const action = (label: string, n: number, help: string) => (
    <row
      role="button"
      label={label}
      help={help}
      disabled={disabled}
      focusable={!disabled}
      h={pageHeight}
      align="center"
      shrink={false}
      radius={4}
      hover={disabled ? undefined : 'surface-hover'}
      onPress={() => {
        if (!disabled) change(n)
      }}
    >
      <text size={11} color="text-weak">
        {label}
      </text>
    </row>
  )
  const less =
    shown > size ? [action(tr('page.less'), Math.max(size, shown - size), tr('page.lessHint', { size }))] : []
  return (
    <row w="full" h={pageHeight} align="center" gap={8} pl={pl} pr={4}>
      <text size={11} shrink={true} truncate={true} color="text-weak">
        {shown === total ? tr('page.showingAll', { total }) : tr('page.showing', { shown, total })}
      </text>
      {shown === total
        ? [...less, action(tr('page.first'), size, tr('page.firstHint'))]
        : [
            ...less,
            action(tr('page.more'), shown + size, tr('page.moreHint', { size })),
            action(tr('page.all'), Infinity, tr('page.allHint', { count: total - shown })),
          ]}
    </row>
  )
}
