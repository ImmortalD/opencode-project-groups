import type { Preferences } from '../gui/types/types'
import { normalize } from '../gui/core/preferences'
const read: (raw: unknown) => Preferences = normalize
export const rows: number = read({}).config.projects.maxRows
// @ts-expect-error persisted row limits must be numbers
export const invalid: Preferences['config']['projects']['maxRows'] = '5'

type GroupConfig = Preferences['config']['recent']
// 汇总数量可以出现在标题里，但不能作为会话状态或优先排序条件。
// @ts-expect-error 项目数不是会话状态
export const invalidStatus: GroupConfig['sessionStatuses'] = ['projects']
// @ts-expect-error 错误状态不能参与优先排序
export const invalidPriority: GroupConfig['priority'] = ['error']
// @ts-expect-error 图标在配置中沿用 dot，icon 仅用于旧版迁移
export const invalidPart: GroupConfig['headerSummaryParts']['running'] = ['icon']
// @ts-expect-error 排序编号从 1 开始
export const invalidSort: GroupConfig['sort'] = 0
// @ts-expect-error 重置和局部更新互斥
export const invalidUpdate: import('../gui/types/types').Action = { only: 'recent', reset: true, patch: {} }
