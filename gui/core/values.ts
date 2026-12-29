import { GROUPS, type Group } from '../constants/groups'

export const clamp = (value: number, min: number, max: number) => Math.max(min, Math.min(max, value))

// Preferences may come from an older release or a manual edit. Keep
// values unknown until each field has passed its own validation.
export type Raw = Record<string, unknown>
export const isObject = (value: unknown): value is Raw =>
  !!value && typeof value === 'object' && !Array.isArray(value)
export const plainObject = (value: unknown): Raw => (isObject(value) ? value : {})
export const uniqueStrings = (value: unknown): string[] =>
  Array.isArray(value) ? Array.from(new Set(value.filter((x): x is string => typeof x === 'string'))) : []
export const validGroups = (value: unknown) =>
  uniqueStrings(value).filter((key): key is Group => GROUPS.some((group) => group === key))
