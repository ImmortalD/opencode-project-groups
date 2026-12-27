import { GROUP, isStatusGroup, type Group } from '../constants/groups'
import { SESSION_HEIGHT } from '../constants/metrics'
import { orderKey } from '../core/keys'
import { afterManualMove, reorder } from '../core/ordering'
import { eligible } from '../core/query'
import { tr } from '../i18n/index'
import type { Host, Row, Store } from '../types/types'
import type { Move } from './drag'

interface ListOptions {
    group: Group
    key: string
    server: string | null
    rows: Row[]
    now: number
    searching: boolean
    limit?: number
    cache?: { sorted: Map<Row[], Row[]>; expiry: { at: number } }
}

// 一个项目对应一个列表，同一服务器的所有项目共用项目组配置，手动顺序则按列表独立保存。
export function sessionList(host: Host, store: Store, options: ListOptions) {
    const { group, key, server, rows, now, searching, limit } = options
    const preferences = store.get()
    const config = preferences.config[group]
    const listKey = orderKey(server, key)
    const order = preferences.orders[listKey]
    const status = isStatusGroup(group)
    const cache = options.cache
    let sorted = cache?.sorted.get(rows)
    if (!sorted) {
        sorted = eligible(rows, config, now, status, searching, order, cache?.expiry)
        cache?.sorted.set(rows, sorted)
    }
    const items = searching ? sorted : sorted.slice(0, limit || config.maxRows)
    const paged = !searching && sorted.length > config.maxRows
    const height =
        config.line && (config.created || config.updated) ? SESSION_HEIGHT.DOUBLE : SESSION_HEIGHT.SINGLE
    const indent = group === GROUP.PROJECTS ? 26 : 10

    // 每个列表只创建一次拖动回调。定位用可见行，保存时包含被日期筛选或分页隐藏的会话。
    const move: Move = (from, to, placement) => {
        const row = items.find((item) => item.key === from)
        const anchor = items.find((item) => item.key === to)
        if (!row || !anchor) return
        if (!!row.pin !== !!anchor.pin) return host.notify(tr('sort.pinnedHint'))
        const all = sorted.length === rows.length ? sorted : eligible(rows, config, now, status, true, order)
        const keys = reorder(
            all.map((item) => item.key),
            from,
            to,
            placement,
        )
        store.set({
            orders: { ...preferences.orders, [listKey]: keys },
            config: { ...preferences.config, [group]: afterManualMove(config, row, anchor) },
        })
    }
    return { group, key, listKey, config, sorted, items, paged, height, indent, move }
}
