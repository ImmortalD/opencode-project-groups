import type { Preferences } from '../types/types'
import { isDraftKey, orderGroup } from './keys'

// Tab IDs are unique only within a window. Keep the combined preferences
// convenient for sorting, but never publish synthetic identities to Store.
export function persistedPreferences(value: Preferences) {
  const flags = Object.fromEntries(Object.entries(value.flags).filter(([key]) => !isDraftKey(key)))
  const orders: Preferences['orders'] = {}
  for (const [key, rows] of Object.entries(value.orders)) {
    // A project itself can be named draft-*. Only session lists
    // contain temporary tab positions.
    const saved = orderGroup(key) ? rows.filter((row) => !isDraftKey(row)) : rows
    if (saved.length || !rows.length) orders[key] = saved
  }
  return { ...value, flags, orders, undo: null }
}

// Store echoes and edits from other windows can arrive while a draft is
// open. Reapply its positions without overwriting the incoming session order.
export function restoreDrafts(next: Preferences, local: Preferences) {
  for (const [key, flag] of Object.entries(local.flags)) {
    if (isDraftKey(key)) next.flags[key] = flag
  }
  for (const [key, rows] of Object.entries(local.orders)) {
    if (!orderGroup(key)) continue
    rows.forEach((id, index) => {
      if (!isDraftKey(id)) return
      const order = (next.orders[key] ??= [])
      order.splice(index, 0, id)
    })
  }
  return next
}
