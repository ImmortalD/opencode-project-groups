import { GROUP, isStatusGroup, type Group } from '../constants/groups'
import { SESSION_HEIGHT } from '../constants/metrics'
import { orderKey } from '../core/keys'
import { afterManualMove, reorder } from '../core/ordering'
import { eligible } from '../core/query'
import { tr } from '../i18n/index'
import type { Host, Row, Store } from '../types/types'
import type { Move } from './drag'

// The group chooses display rules while the list key identifies a
// specific sequence of rows. They differ for each project under Projects.
interface ListOptions {
    group: Group
    key: string
    server: string | null
    rows: Row[]
    now: number
    searching: boolean
    limit?: number
    revealDraft?: string
    cache?: { sorted: Map<Row[], Row[]>; expiry: { at: number } }
}

// Each project has a separate list. All projects on the server
// share the group configuration but retain independent manual orders.
export function sessionList(host: Host, store: Store, options: ListOptions) {
    const { group, key, server, rows, now, searching, limit } = options
    const preferences = store.get()
    const config = preferences.config[group]
    const listKey = orderKey(server, key)
    const order = preferences.orders[listKey]
    const status = isStatusGroup(group)
    const cache = options.cache
    // Cache the eligible sequence before taking a page. Expanding or
    // shrinking a list can then reuse sorting and the date expiry
    // calculated for the full sequence.
    let sorted = cache?.sorted.get(rows)
    if (!sorted) {
        sorted = eligible(rows, config, now, status, searching, order, cache?.expiry)
        cache?.sorted.set(rows, sorted)
    }
    let count = limit || config.maxRows
    // Pins, priorities or ascending sort can push a new draft beyond
    // the first page. Expand only on first activation so a later manual
    // collapse is respected.
    if (options.revealDraft && sorted.length > count) {
        const at = sorted.findIndex((row) => row.id === options.revealDraft)
        if (at >= count) count = Math.ceil((at + 1) / config.maxRows) * config.maxRows
    }
    // Search exposes every matching row. Browsing retains the footer
    // after Show All so the user can still step back one page at a time.
    const items = searching ? sorted : sorted.slice(0, count)
    const paged = !searching && sorted.length > config.maxRows
    const height =
        config.line && (config.created || config.updated) ? SESSION_HEIGHT.DOUBLE : SESSION_HEIGHT.SINGLE
    const indent = group === GROUP.PROJECTS ? 26 : 10

    // Share one drag callback per list. Locate the endpoints among
    // visible rows, then save the order including sessions hidden by
    // date filters or pagination.
    const move: Move = (from, to, placement) => {
        const row = items.find((item) => item.key === from)
        const anchor = items.find((item) => item.key === to)
        if (!row || !anchor) return
        // Pinning outranks every manual position. Reject a move across that
        // boundary before changing either the saved sequence or the
        // group's priorities.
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
