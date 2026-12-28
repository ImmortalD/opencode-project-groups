import en from '../../gui/locales/en.json' with { type: 'json' }
import zh from '../../gui/locales/zh.json' with { type: 'json' }

// Simulate Desktop language selection for tests running under Node.
export function mockI18n() {
    return {
        Date: String,
        Locale: () => ({ id: 'zh', tag: 'zh' }),
        Changed: { Connect() {} },
        T(key: string, args: Record<string, string | number> = {}) {
            const lang = this.Locale().id
            const catalog: Record<string, string> = lang === 'zh' ? zh : en
            const form = lang !== 'zh' && args.count === 1 ? 'one' : 'other'
            const message = catalog[key] ?? catalog[`${key}.${form}`]
            if (!message) throw Error(`Missing translation: ${key}`)
            return message.replace(/\{\{(\w+)\}\}/g, (_, name: string) => String(args[name]))
        },
    }
}
