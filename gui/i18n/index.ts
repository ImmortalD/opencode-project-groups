// Infer keys from the English catalog at compile time. Desktop
// loads translations, selects plural forms and falls back to
// English at runtime.
type Catalog = typeof import('../locales/en.json')

// Callers supply a base key and count. Strip plural suffixes so
// code cannot accidentally force the English form in another language.
type PluralKey<K> = K extends `${infer Base}.other` ? Base : never
type Message = Exclude<keyof Catalog, `${string}.one` | `${string}.other`> | PluralKey<keyof Catalog>
let i18n: I18nService

// Bind the window language service before building any labels.
// Language changes need a redraw even when preferences are unchanged.
export function bindLanguage(ctx: WindowContext, invalidate: () => void) {
    i18n = ctx.GetService('I18n')
    i18n.Changed.Connect(invalidate)
}

export function tr(key: Message, args?: Record<string, string | number>): string {
    return i18n.T(key, args)
}

export function selectionLabel(name: string, count: number) {
    return tr('batch.selected', { name, count })
}

export function confirmation(action: string, count: number) {
    return tr('batch.confirm', { action, count })
}

export function timestampLabel(value: string, label: string) {
    if (!label) return value
    return tr(/^\d{2,4}-/.test(value) ? 'time.dateLabel' : 'time.label', { value, label })
}
