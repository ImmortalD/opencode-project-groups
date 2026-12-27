import ui from '@opencode/ui'
import { PARTS, STATUS, type SummaryKey } from '../constants/groups'
import { readSummary } from '../core/summary'
import { tr } from '../i18n/index'
import { check, movable } from '../components/controls'
import { setting } from '../components/forms'
import { inlineSummary, summaryItems, summaryNames } from '../components/display'
import { badge } from '../components/icons'
import type { Config, Group, Preferences, ProjectRow, SummaryField } from '../types/types'
import type { picker } from '../components/color'

// 顺序包含未勾选项。拖动只改变排列，不能顺带打开用户已关闭的选项。
export function orderedChecks<T extends string>(
  id: string,
  order: T[],
  active: T[],
  titles: Record<T, string>,
  save: (order: T[], active: T[]) => void,
) {
  return order.map((key) =>
    movable(
      id,
      order,
      key,
      <row gap={3} align="center" px={5} py={2} radius={6} fill="surface-2">
        <text size={11} color="text-weaker">
          {'⠿'}
        </text>
        {check(titles[key], active.includes(key), (checked) =>
          save(
            order,
            order.filter((item) => (item === key ? checked : active.includes(item))),
          ),
        )}
      </row>,
      (next) =>
        save(
          next,
          next.filter((item) => active.includes(item)),
        ),
    ),
  )
}

function colorButton(id: string, color: string, select: () => void) {
  return (
    <row
      key={'color-' + id}
      w={94}
      h={26}
      gap={5}
      border="border-weak"
      borderWidth={1}
      center={true}
      radius={6}
      focusable={true}
      role="button"
      label={tr('color.choose') + ' ' + color}
      help={tr('color.choose')}
      hover="surface-hover"
      onPress={select}
    >
      <box w={17} h={17} radius={9} fill={ui.hex(color)} border="border-weak" borderWidth={1} />
      <text size={11} color="text-base">
        {color.toUpperCase()}
      </text>
    </row>
  )
}

function statusHint(key: SummaryKey) {
  switch (key) {
    case STATUS.PENDING:
      return tr('status.pendingHint')
    case STATUS.ERROR:
      return tr('status.errorHint')
    case STATUS.INPUT:
      return tr('status.inputHint')
    default:
      return null
  }
}

export function summarySettings(
  group: Group,
  preferences: Preferences,
  colors: ReturnType<typeof picker>,
  patch: (values: Partial<Config>) => void,
) {
  const config = preferences.config[group]
  const names = summaryNames()
  function preview(title: string, counts: Record<string, number>, item?: Pick<ProjectRow, 'key' | 'name'>) {
    const field = item ? 'projectSummary' : 'headerSummary'
    return (
      <row gap={6} align="center" py={4}>
        {item ? badge(ui, preferences, item) : null}
        <text size={12} weight="medium" color={item ? undefined : 'text-strong'}>
          {title}
        </text>
        {inlineSummary(summaryItems(config, counts, field), { shrink: true, minW: 0 })}
      </row>
    )
  }
  function fields(field: SummaryField, title: string) {
    // 项目行和分组标题共用控件，但存储和拖动标识都要按 field 隔离。
    const prefix = group + '-' + field
    const { order, shown, parts, colors: ink } = readSummary(config, field)
    const rows = [
      setting(
        tr('display.order', { title }),
        tr('display.orderHint'),
        orderedChecks(
          prefix,
          order,
          order.filter((key) => shown[key]),
          names,
          (next, active) =>
            patch({
              [field]: next,
              [field + 'Shown']: Object.fromEntries(next.map((key) => [key, active.includes(key)])),
            }),
        ),
      ),
    ]
    for (const key of order) {
      const id = prefix + '-' + key
      const enabled = parts[key]
      const choices = Array.from(new Set([...enabled, ...PARTS]))
      rows.push(
        setting(title + ' · ' + names[key], statusHint(key), [
          ...orderedChecks(
            id,
            choices,
            enabled,
            { dot: tr('display.icon'), number: tr('display.count'), text: 'Aa' },
            (_, active) => patch({ [field + 'Parts']: { ...parts, [key]: active } }),
          ),
          colorButton(id, ink[key], () =>
            colors.open(ink[key], (value) => patch({ [field + 'DotColors']: { ...ink, [key]: value } })),
          ),
        ]),
      )
    }
    return rows
  }
  return { fields, preview }
}
