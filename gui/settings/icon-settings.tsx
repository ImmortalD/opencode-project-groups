import { ICON_RULE, option } from '../constants/options'
import ui from '@opencode/ui'
import type { Host, Store, Groups, Preferences, ProjectRow, IconStyle } from '../types/types'
import { tr } from '../i18n/index'
import { badge, style, patterns, palette, showInitial } from '../components/icons'
import { card } from '../components/forms'
import { button, weak, check, select } from '../components/controls'
import type { picker } from '../components/color'
export function iconSettings(
  ctx: WindowContext,
  host: Host,
  changed: ScriptSignal,
  store: Store,
  colors: ReturnType<typeof picker>,
) {
  const input = ctx.CreateEditor()
  const { dispatch, set } = store
  const redraw = () => changed.Fire()
  input.Changed.Connect(redraw)
  let draft: { project: ProjectRow; value: IconStyle } | null = null,
    filter = 0
  function icons(nodes: UiNode[], p: Preferences, g: Groups) {
    nodes.push(
      <col w="full" gap={10} fill="surface-1" border="border-weak" borderWidth={1} radius={10} px={14} py={10}>
        <row w="full" align="center" gap={12} wrap={true}>
          <text size={12} weight="medium" color="text-base" grow={1}>
            {tr('common.display')}
          </text>
          {check(tr('icons.initials'), p.initials, (initials) => set({ initials }))}
        </row>
        <box w="full" h={1} fill="border-weak" />
        <row w="full" gap={8} align="center" wrap={true}>
          <field editor={input} placeholder={tr('icons.search')} grow={1} shrink={true} minW={160} size="small" />
          {select(
            tr('icons.type'),
            [
              [0, tr('icons.all')],
              [1, tr('icons.initial')],
              [2, tr('icons.solid')],
              [3, tr('icons.custom')],
            ],
            filter,
            (v) => {
              filter = +v
              redraw()
            },
            { w: 136 },
          )}
          {button(
            tr('icons.reset'),
            () => {
              input.SetText('')
              filter = 0
              redraw()
            },
            { variant: 'outline' },
          )}
        </row>
      </col>,
    )
    const filtered = []
    for (const x of g.projects) {
      const v = style(p, x),
        kind = v.shape ? 3 : showInitial(v.rule, p.initials) ? 1 : 2
      const type =
        kind === 3
          ? tr('icons.customName', { name: tr(patterns[v.shape]?.[0] ?? 'pattern.initial') })
          : kind === 1
            ? tr('icons.initial')
            : tr('icons.solid')
      if (
        (filter && filter !== kind) ||
        ![x.name, x.directory, v.color, type].join(' ').toLowerCase().includes(input.Text().toLowerCase())
      )
        continue
      filtered.push(
        <row w="full" gap={10} align="center" py={10}>
          {badge(ui, p, x)}
          <col gap={2} grow={1} shrink={true} minW={0}>
            <text size={13} weight="medium" truncate={true}>
              {x.name}
            </text>
            {weak(x.directory || tr('project.noDirectory'))}
            {weak(type + ' · ' + v.color)}
          </col>
          {select(
            tr('icons.initial'),
            [
              [ICON_RULE.INHERIT, tr('icons.default')],
              [ICON_RULE.SHOW, tr('icons.always')],
              [ICON_RULE.HIDE, tr('icons.never')],
            ],
            v.rule,
            (rule) =>
              dispatch({ icon: x.key, value: { ...v, rule: option(ICON_RULE, +rule, ICON_RULE.INHERIT) } }),
            { w: 112 },
          )}
          {button(
            tr('icons.edit'),
            () => {
              draft = { project: x, value: { ...v } }
              colors.sync(v.color)
              host.svc('Dialog').Open('project-icon')
            },
            { variant: 'outline' },
          )}
          {button(tr('action.reset'), () => dispatch({ icon: x.key, value: { rule: v.rule } }), {
            variant: 'ghost',
          })}
        </row>,
      )
    }
    if (filtered.length) nodes.push(card(filtered))
    else nodes.push(weak(tr('icons.empty')))
  }

  function iconEditor() {
    const p = store.get()
    if (!draft) return null
    const { project } = draft,
      key = project.key,
      nodes = []
    const close = () => {
      draft = null
      host.svc('Dialog').Close()
    }
    const value = { ...draft.value, color: colors.value() }
    const reset = () => {
      draft!.value = { ...value, shape: 0 }
      colors.sync(style({ ...p, icons: {} }, project).color)
      redraw()
    }
    const validColor = colors.ready()
    nodes.push(
      <row w="full" align="center" gap={10} wrap={true}>
        {badge(ui, p, project, value)}
        <col gap={2} grow={1} shrink={true} minW={110}>
          <text size={14} weight="semibold" color="text-strong">
            {tr('icons.edit')}
          </text>
          <text size={12} color="text-weak" truncate={true}>
            {project.name}
          </text>
        </col>
        {button(tr('action.reset'), reset, { variant: 'ghost' })}
        {button(tr('action.cancel'), close, { variant: 'outline' })}
        {button(
          tr('action.save'),
          () => {
            if (validColor) {
              close()
              dispatch({ icon: key, value })
            }
          },
          { disabled: !validColor, variant: 'primary' },
        )}
      </row>,
    )
    nodes.push(
      <col w="full" gap={8} fill="surface-1" border="border-weak" borderWidth={1} radius={10} px={14} py={12}>
        <text size={12} weight="medium" color="text-base">
          {tr('icons.pattern')}
        </text>
        <box cols={4} gap={6} w="full">
          {patterns.map(([name], shape) => (
            <button
              text={tr(name)}
              size="small"
              variant={shape === value.shape ? 'neutral' : 'outline'}
              w="full"
              onPress={() => {
                if (draft) draft.value.shape = shape
                redraw()
              }}
            />
          ))}
        </box>
      </col>,
    )
    nodes.push(
      <col w="full" gap={10} fill="surface-1" border="border-weak" borderWidth={1} radius={10} px={14} py={12}>
        {colors.panel()}
        <box cols={20} gap={5} w="full">
          {palette.map((color, i) => (
            <box
              key={'swatch-' + i}
              w="full"
              aspect={1}
              radius={5}
              fill={ui.hex(color)}
              focusable={true}
              help={color}
              onPress={() => colors.sync(color)}
              border={color === value.color ? 'text-strong' : undefined}
              borderWidth={color === value.color ? 2 : 0}
            />
          ))}
        </box>
        {weak(tr('icons.previewHint'))}
      </col>,
    )
    return (
      <col h="full" w="full" scrollY={true} gap={12} pad={16}>
        {nodes}
      </col>
    )
  }

  ctx.AddDialog({
    id: 'project-icon',
    title: tr('settings.icons'),
    size: 'large',
    onDismiss: () => {
      draft = null
    },
    // 弹窗里的输入框需要宿主在焦点变化时重新渲染。
    render: iconEditor,
  })
  return icons
}
