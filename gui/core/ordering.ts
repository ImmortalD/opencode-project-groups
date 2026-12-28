import type { Config, Placement, SessionRow } from '../types/types'
import { hasStatus } from './status'

// The first enabled status wins when several apply. Unmatched rows
// share the last rank and use the normal ordering within it.
export function rank(row: SessionRow, config: Config) {
    const index = config.priority.findIndex((key) => hasStatus(row, key))
    return index < 0 ? config.priority.length : index
}

// A move across ranks would snap back on the next sort. Clear
// priority only for the affected configuration and leave pinning
// to the caller.
export function afterManualMove(config: Config, row: SessionRow, anchor?: SessionRow): Config {
    return anchor && rank(row, config) !== rank(anchor, config) ? { ...config, priority: [] } : config
}

// Resolve the anchor after extracting the source so forward and
// backward moves use the same insertion rule.
export function reorder<T>(keys: T[], from: T, to: T, placement: Placement) {
    if (from === to || !keys.includes(from) || !keys.includes(to)) return keys
    const result = keys.filter((k) => k !== from)
    result.splice(result.indexOf(to) + (placement === 'after' ? 1 : 0), 0, from)
    return result
}

// Saved project order may cover only part of the current list.
// Equal fallback ranks preserve discovery order for newly arrived projects.
export function ordered<T extends { key: string }>(rows: T[], order?: string[]) {
    if (!Array.isArray(order)) return rows
    const index = new Map(order.filter((k) => typeof k === 'string').map((k, i) => [k, i]))
    return rows.slice().sort((a, b) => (index.get(a.key) ?? order.length) - (index.get(b.key) ?? order.length))
}
export const toggle = <T>(xs: T[], k: T) => (xs.includes(k) ? xs.filter((x) => x !== k) : [...xs, k])
