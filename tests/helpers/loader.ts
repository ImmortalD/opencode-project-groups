import fs from 'node:fs'
import path from 'node:path'
import ts from 'typescript'
import { mockI18n } from './i18n.ts'
// Convert ESM to synchronous factories in memory so each simulated
// window can own a separate module cache.
const compiled = new Map<string, { source: string; fn: Function }>()
function compile(file: string) {
    const source = fs.readFileSync(file, 'utf8')
    const old = compiled.get(file)
    if (old?.source === source) return old.fn
    const js = ts.transpileModule(source, {
        fileName: file,
        compilerOptions: {
            target: ts.ScriptTarget.ES2021,
            module: ts.ModuleKind.CommonJS,
            jsx: ts.JsxEmit.React,
            jsxFactory: '__rune_jsx',
        },
    }).outputText
    const fn = new Function(
        'require',
        'module',
        'exports',
        'task',
        '__rune_jsx',
        js + '\n//# sourceURL=' + file.replaceAll('\\', '/'),
    )
    compiled.set(file, { source, fn })
    return fn
}
function createLoader(root: string, services: Record<string, any> = {}, task?: object) {
    const cache = new Map()
    function jsx(tag: string | Function, props: Record<string, unknown>, ...items: unknown[]) {
        const children = items.flat(Infinity).filter((x) => x != null && typeof x !== 'boolean')
        if (typeof tag === 'function')
            return tag({ ...props, children: children.length === 1 ? children[0] : children })
        const ui = services['@opencode/ui']
        if (tag === 'text' || tag === 'icon') return ui[tag](children.join(''), props || {})
        return ui[tag](props || {}, children)
    }
    function load(name: string, base = root): any {
        if (Object.hasOwn(services, name)) {
            const service = services[name]
            return new Proxy(service, { get: (target, key) => (key === 'default' ? target : target[key]) })
        }
        const file = ['.ts', '.tsx'].map((ext) => path.resolve(base, name + ext)).find((f) => fs.existsSync(f))
        if (!file) throw Error('Missing test module: ' + name)
        if (cache.has(file)) return cache.get(file).exports
        const mod = { exports: {} }
        cache.set(file, mod)
        compile(file)((id: string) => load(id, path.dirname(file)), mod, mod.exports, task, jsx)
        return mod.exports
    }
    return load
}
const load = createLoader(path.resolve(import.meta.dirname, '../../gui'), { '@opencode/ui': {} })
load('./i18n/index').bindLanguage({ GetService: mockI18n }, () => {})
export { createLoader, load }
