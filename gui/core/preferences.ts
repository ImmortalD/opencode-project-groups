import type { Action, Preferences } from '../types/types'
import { GROUPS } from '../constants/groups'
import { defaults } from './defaults'
import { normalize } from './normalize'
import { orderGroup } from './keys'
import { reorder, ordered, toggle } from './ordering'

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
        if (a.reset || a.patch?.sort) {
            next.orders = Object.fromEntries(Object.entries(p.orders).filter(([id]) => orderGroup(id) !== key))
        }
        const c = a.reset ? defaults(key) : { ...p.config[key], ...a.patch }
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
    let value = normalize(store.Get())
    store.Changed.Connect((raw) => {
        if (raw == null) return
        // Store 会回送本窗口刚写入的配置。撤销仅保存在内存中，跨窗口修改后不能恢复旧快照。
        const previous = value
        value = normalize(raw)
        if (
            previous.undo &&
            JSON.stringify(previous.config) === JSON.stringify(value.config) &&
            JSON.stringify(previous.orders) === JSON.stringify(value.orders)
        )
            value.undo = previous.undo
        changed.Fire()
    })
    function dispatch(a: Action) {
        value = update(value, a)
        store.Set({ ...value, undo: null })
        changed.Fire()
    }
    return { get: () => value, dispatch, set: (global: Partial<Preferences>) => dispatch({ global }) }
}
export { normalize, defaults, orderGroup, update, reorder, ordered, toggle, preferences }
