import { tr } from '../i18n/index'
import { TOOLBAR_HEIGHT } from '../constants/metrics'
type Options = { cc: boolean; word: boolean; regex: boolean }
function searchIcon() {
  return (
    <frame key="sidebar-search-icon" w={20} h={20} center={true}>
      <canvas
        w={14}
        h={14}
        viewBox={[24, 24]}
        shapes={[
          { kind: 'circle', center: [10.5, 10.5], radius: 6.5, stroke: 'text-weak', strokeWidth: 1.8 },
          { kind: 'line', from: [15.5, 15.5], to: [20.5, 20.5], color: 'text-weak', width: 1.8 },
        ]}
      />
    </frame>
  )
}
function compact(text: string, help: string, onPress: () => void, active = false) {
  return (
    <frame
      key={'search-' + text}
      w={text === 'Cc' ? 19 : 16}
      h={20}
      center={true}
      radius={4}
      role="button"
      focusable={true}
      label={help}
      help={help}
      hover="surface-hover"
      fill={active ? 'surface-selected' : undefined}
      onPress={onPress}
    >
      <text size={10} weight={active ? 'bold' : 'regular'} color={active ? 'text-interactive' : 'text-weak'}>
        {text}
      </text>
    </frame>
  )
}

export function searchBar(
  editor: Editor,
  q: Options,
  searching: boolean,
  clear: () => void,
  submit: () => void,
  refresh: () => void,
) {
  return (
    <row
      key="sidebar-toolbar"
      w="full"
      h={TOOLBAR_HEIGHT}
      px={4}
      align="center"
      gap={1}
      radius={8}
      border="border-weak"
      borderWidth={1}
      fill="surface-1"
    >
      {searchIcon()}
      <field
        key="sidebar-search"
        editor={editor}
        label={tr('search.title')}
        placeholder={tr('search.title')}
        variant="bare"
        grow={1}
        shrink={true}
        minW={0}
        keys={['ArrowUp', 'ArrowDown', 'Escape']}
        onSubmit={submit}
      />
      {searching ? compact('×', tr('search.clear'), clear) : null}
      {(
        [
          ['cc', 'Cc', tr('search.case')],
          ['word', 'W', tr('search.word')],
          ['regex', '.*', tr('search.regex')],
        ] as const
      ).map(([k, t, help]) =>
        compact(
          t,
          help,
          () => {
            q[k] = !q[k]
            editor.Focus()
            refresh()
          },
          q[k],
        ),
      )}
    </row>
  )
}
