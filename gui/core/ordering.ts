import type { Config, Placement, SessionRow } from '../types/types'
import { hasStatus } from './status'

export function rank(row: SessionRow, config: Config) {
    const index = config.priority.findIndex((key) => hasStatus(row, key))
    return index < 0 ? config.priority.length : index
}

// 跨越优先级拖动后，若保留原规则，下一次排序会把会话移回原来的区段。
export function afterManualMove(config: Config, row: SessionRow, anchor?: SessionRow): Config {
    return anchor && rank(row, config) !== rank(anchor, config) ? { ...config, priority: [] } : config
}

export function reorder<T>(keys: T[], from: T, to: T, placement: Placement) {
    if (from === to || !keys.includes(from) || !keys.includes(to)) return keys
    const result = keys.filter((k) => k !== from)
    result.splice(result.indexOf(to) + (placement === 'after' ? 1 : 0), 0, from)
    return result
}
export function ordered<T extends { key: string }>(rows: T[], order?: string[]) {
    if (!Array.isArray(order)) return rows
    const index = new Map(order.filter((k) => typeof k === 'string').map((k, i) => [k, i]))
    return rows.slice().sort((a, b) => (index.get(a.key) ?? order.length) - (index.get(b.key) ?? order.length))
}
export const toggle = <T>(xs: T[], k: T) => (xs.includes(k) ? xs.filter((x) => x !== k) : [...xs, k])
