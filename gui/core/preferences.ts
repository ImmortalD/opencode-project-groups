import type { Action, Preferences } from '../types/types'
import { GROUPS } from '../constants/groups'
import { tr } from '../i18n/index'
import { defaults } from './defaults'
import { normalize } from './normalize'
import { persistedPreferences, restoreDrafts } from './draft-preferences'
import { orderGroup } from './keys'
import { reorder, ordered, toggle } from './ordering'

// Each edit consumes the single undo slot. A reset captures the
// group and its manual positions together because restoring one
// without the other changes row order.
function update(p: Preferences, a: Action) {
  const next: Preferences = { ...p, config: { ...p.config }, undo: null }
  if ('undo' in a) {
    if (!p.undo) return p
    next.config[p.undo.key] = p.undo.value
    next.orders = p.undo.orders
  } else if ('icon' in a) {
    next.icons = { ...p.icons, [a.icon]: a.value }
  } else if ('global' in a) {
    Object.assign(next, a.global)
  } else if (GROUPS.includes(a.only)) {
    const key = a.only
    if (a.reset) next.undo = { key, value: p.config[key], orders: p.orders }
    // An explicit time sort takes precedence over earlier drags. Only
    // remove orders belonging to this group, including its per-project lists.
    if (a.reset || a.patch?.sort) {
      next.orders = Object.fromEntries(Object.entries(p.orders).filter(([id]) => orderGroup(id) !== key))
    }
    const c = a.reset ? defaults(key) : { ...p.config[key], ...a.patch }
    // Enabling an empty time line restores both fields. Turning off the
    // last field instead hides the line so it consumes no height.
    if (!c.created && !c.updated) {
      if (a.patch?.line) c.created = c.updated = true
      else c.line = false
    }
    next.config[key] = c
  }
  return next
}
function preferences(ctx: WindowContext, changed: ScriptSignal) {
  const store = ctx.GetService('Store').Value('preferences', {})
  // Older versions persisted temporary keys. Ignore them even on first
  // load: a new window might already be using the same native tab ID.
  let value: Preferences = persistedPreferences(normalize(store.Get()))
  let warned = false
  store.Changed.Connect((raw) => {
    if (raw == null) return
    // Store echoes local writes. Preserve the in-memory undo snapshot
    // across that echo only while the configuration and order still match.
    const previous = value
    value = restoreDrafts(persistedPreferences(normalize(raw)), previous)
    if (
      previous.undo &&
      JSON.stringify(previous.config) === JSON.stringify(value.config) &&
      JSON.stringify(previous.orders) === JSON.stringify(value.orders)
    )
      value.undo = previous.undo
    changed.Fire()
  })

  // Publish the new object locally before writing it. Undo belongs to
  // this window and must never become part of another window's history.
  function dispatch(a: Action) {
    value = update(value, a)
    try {
      store.Set(persistedPreferences(value))
      warned = false
    } catch {
      // Preserve the window's edits and retry the full snapshot on the
      // next change. A failing store must not produce a toast per key.
      if (!warned) ctx.GetService('Toast').Show({ title: tr('error.preferences') })
      warned = true
    }
    changed.Fire()
  }
  return { get: () => value, dispatch, set: (global: Partial<Preferences>) => dispatch({ global }) }
}
export { normalize, defaults, orderGroup, update, reorder, ordered, toggle, preferences }
