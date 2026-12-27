import { weak } from './controls'
import { tr } from '../i18n/index'
import type { Host } from '../types/types'
type Content = UiNode | null
const caption = (title: string, desc?: string | null) => (
  <col gap={4} grow={1} shrink={true} minW={145}>
    {[
      <text size={13} weight="medium" color="text-strong" wrap={true}>
        {title}
      </text>,
      desc ? (
        <text size={12} color="text-weak" lineHeight={18} wrap={true}>
          {desc}
        </text>
      ) : null,
    ].filter(Boolean)}
  </col>
)

function setting(title: string, desc: string | null, controls: Content | Content[]) {
  const content = Array.isArray(controls) ? (
    <row gap={8} wrap={true} align="center" justify="end" shrink={true} minW={0} minH={28}>
      {controls}
    </row>
  ) : (
    controls
  )
  return (
    <row w="full" gap={16} align="center" py={15}>
      {caption(title, desc)}
      {content}
    </row>
  )
}

function block(title: string, desc: string | null, controls: Content) {
  return (
    <col w="full" gap={10} py={15}>
      <col gap={2} w="full">
        {[
          <text size={13} weight="medium" color="text-strong">
            {title}
          </text>,
          desc ? (
            <text size={12} color="text-weak" lineHeight={18} wrap={true}>
              {desc}
            </text>
          ) : null,
        ].filter(Boolean)}
      </col>
      {controls}
    </col>
  )
}

function separatedRows(items: Content[]) {
  const out = []
  for (const item of items.filter(Boolean)) {
    if (out.length) out.push(<box w="full" h={1} fill="border-weak" />)
    out.push(item)
  }
  return out
}

function card(items: Content[], key?: string) {
  return (
    <col
      key={key}
      layout={false}
      enter="none"
      exit="none"
      w="full"
      gap={0}
      fill="surface-1"
      radius={10}
      border="border-weak"
      borderWidth={1}
      px={19}
      py={2}
    >
      {separatedRows(items)}
    </col>
  )
}

function segments(
  label: string,
  pairs: [string | number, string][],
  current: number | string,
  fn: (value: string) => void,
) {
  return (
    <segmented
      label={label}
      showLabels={true}
      value={String(current)}
      items={pairs.map(([value, name]) => ({ id: String(value), label: name }))}
      onChange={(e) => e.value != null && fn(e.value)}
    />
  )
}

type SaveNumber = (value: number) => void
interface NumericInput {
  editor: Editor
  value: number
  save: SaveNumber
  draft: string
  apply: (submit?: boolean) => void
  step: (delta: number) => void
}

// 在窗口生命周期内复用编辑器；重绘时只替换回调，避免输入中途丢失光标。
export function numericInputs(ctx: WindowContext, host: Host) {
  const numbers = new Map<string, NumericInput>()
  function spinner(
    id: string,
    label: string,
    unit: 'unit.day' | 'unit.session' | 'px',
    value: number,
    min: number,
    max: number,
    save: SaveNumber,
  ) {
    const state = numbers.get(id) ?? createInput()
    function createInput(): NumericInput {
      const editor = ctx.CreateEditor()
      const state = { editor, value, save, draft: String(value), apply, step }
      numbers.set(id, state)
      editor.SetText(String(value))
      function apply(submit = false) {
        if (numbers.get(id) !== state) return
        const text = editor.Text(),
          next = Number(text)
        if (text === '' || (min < 0 && text === '-')) {
          state.draft = text
          if (!submit) return
          host.notify(tr('number.range', { min, max }))
          editor.SetText(String(state.value))
          return
        }
        if (!(min < 0 ? /^-?\d+$/ : /^\d+$/).test(text) || next < min || next > max) {
          editor.SetText(state.draft)
          return
        }
        state.draft = text
        if (next === state.value) return
        state.value = next
        state.save(next)
      }
      function step(delta: number) {
        editor.SetText(String(Math.min(max, Math.max(min, state.value + delta))))
        state.apply()
      }
      editor.Changed.Connect(() => state.apply())
      editor.KeyPressed.Connect((key) => {
        if (key === 'ArrowUp' || key === 'ArrowDown') state.step(key === 'ArrowUp' ? 1 : -1)
      })
      return state
    }
    state.save = save
    if (state.value !== value) {
      state.value = value
      state.draft = String(value)
      state.editor.SetText(String(value))
    }
    const unitLabel = (count: number) => unit === 'px' ? unit : tr(unit, { count })
    const arrow = (delta: number) => (
      <frame
        key={id + (delta > 0 ? '-up' : '-down')}
        w={18}
        h={12}
        center={true}
        role="button"
        label={tr(delta > 0 ? 'number.increase' : 'number.decrease', { unit: unitLabel(1) })}
        hover="surface-hover"
        radius={3}
        onPress={() => state.step(delta)}
      >
        <text size={9} color="text-weak">
          {delta > 0 ? '▲' : '▼'}
        </text>
      </frame>
    )
    return [
      <row key={id + '-control'} w={76} h={28} align="center" gap={0}>
        <field
          key={id}
          editor={state.editor}
          w={76}
          label={label}
          keys={['ArrowUp', 'ArrowDown']}
          onSubmit={() => state.apply(true)}
        />
        <col pin={{ right: 2, top: 2 }}>
          {arrow(1)}
          {arrow(-1)}
        </col>
      </row>,
      weak(unitLabel(value)),
    ]
  }

  function reset(group: string) {
    for (const id of numbers.keys()) if (id.startsWith(group + '-')) numbers.delete(id)
  }
  return { spinner, reset }
}
export { setting, block, card, segments, separatedRows }
