import type { Preferences } from '../gui/types/types'
import { normalize } from '../gui/core/preferences'
const read: (raw: unknown) => Preferences = normalize
export const rows: number = read({}).config.projects.maxRows
// @ts-expect-error persisted row limits must be numbers
export const invalid: Preferences['config']['projects']['maxRows'] = '5'

type GroupConfig = Preferences['config']['recent']
// Totals belong in headers. Row status and sorting each accept a
// narrower set of keys.
// @ts-expect-error project counts are not session states
export const invalidStatus: GroupConfig['sessionStatuses'] = ['projects']
// @ts-expect-error errors cannot be used as priority keys
export const invalidPriority: GroupConfig['priority'] = ['error']
// @ts-expect-error the stored icon key is dot; icon is only a migration input
export const invalidPart: GroupConfig['headerSummaryParts']['running'] = ['icon']
// @ts-expect-error sort IDs start at one
export const invalidSort: GroupConfig['sort'] = 0
// @ts-expect-error reset and patch are mutually exclusive
export const invalidUpdate: import('../gui/types/types').Action = { only: 'recent', reset: true, patch: {} }
