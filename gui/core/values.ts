import { GROUPS, type Group } from '../constants/groups'

// 持久化数据可能来自旧版本或手动编辑。只有通过校验后才能作为运行时配置使用。
export type Raw = Record<string, unknown>
export const isObject = (value: unknown): value is Raw =>
    !!value && typeof value === 'object' && !Array.isArray(value)
export const plainObject = (value: unknown): Raw => (isObject(value) ? value : {})
export const uniqueStrings = (value: unknown): string[] =>
    Array.isArray(value) ? Array.from(new Set(value.filter((x): x is string => typeof x === 'string'))) : []
export const validGroups = (value: unknown) =>
    uniqueStrings(value).filter((key): key is Group => GROUPS.some((group) => group === key))
