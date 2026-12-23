import type { Preferences } from '../gui/types/types'
import { normalize } from '../gui/core/preferences'
const read: (raw: unknown) => Preferences = normalize
export const rows: number = read({}).config.projects.maxRows
// @ts-expect-error persisted row limits must be numbers
export const invalid: Preferences['config']['projects']['maxRows'] = '5'
