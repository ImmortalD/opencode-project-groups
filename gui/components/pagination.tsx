import { tr } from '../i18n/index'

// Virtual lists account for the footer before mounting it. Keep the
// row and each clickable target at this same height.
export const pageHeight = 24

// The callback receives a visible row limit, not a page number.
// Infinity represents Show All even if more sessions arrive later.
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
  // Compute Less from the actual number shown. This keeps incremental
  // collapse available after Show All and never shrinks below the first page.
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
