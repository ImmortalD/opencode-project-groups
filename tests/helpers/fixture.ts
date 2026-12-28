import path from 'node:path'
import { createLoader } from './loader.ts'
import { mockI18n } from './i18n.ts'
export interface Options {
    seed?: object
    stores?: Record<string, unknown>
    cacheMemo?: boolean
    bounds?: Record<string, Rect>
    beforeInit?: (services: Services) => void
    onSignalVersionRead?: () => void
}
type Rect = { x: number; y: number; width: number; height: number }
// Keep dynamic properties at the mock boundary so tests can replace
// services or remove APIs missing from older hosts.
type Services = Record<string, Record<string, any>>
export type MenuItem = {
    id?: string
    title?: string
    kind?: string
    detail?: string
    enabled?: boolean
    children: MenuItem[]
}
export type MenuSpec = { items: MenuItem[]; x: number; y: number }
export type Node = {
    shapes: { kind: string; stroke?: string; color?: string; fill?: string; fillRule?: 'evenodd' | 'nonzero'; d?: string; strokeWidth?: number }[]
    children: Node[]
    [key: string]: any
}
export type App = ReturnType<typeof fixture>
function fixture(options: Options = {}) {
    const root = path.resolve(import.meta.dirname, '../../gui'),
        slots: Record<string, any> = {},
        pages: Record<string, any> = {},
        opened: { sessionId?: string }[] = [],
        writes: unknown[][] = []
    const signal = () => {
        let n = 0
        const handlers: ((...args: unknown[]) => void)[] = []
        return {
            Connect: (f: (...args: unknown[]) => void) => handlers.push(f),
            Fire: (...args: unknown[]) => {
                n++
                for (const f of handlers) f(...args)
            },
            Version: () => {
                options.onSignalVersionRead?.()
                return n
            },
        }
    }
    const ui = new Proxy(
        {
            icon: (name: string, props: object) => ({ kind: 'icon', name, ...props }),
            hex: (c: string) => c,
            text: (text: string, props: object) => ({ text, ...props }),
            rich: (segments: { text?: string }[]) => ({ text: segments.map((x) => x.text || x).join('') }),
        },
        {
            get: (o, k) =>
                o[k as keyof typeof o] || ((props: object, children: Node[]) => ({ kind: k, ...props, children })),
        },
    )
    const jobs: unknown[] = [],
        queued: (() => unknown)[] = []
    const task = {
        spawn: (f: () => unknown) => jobs.push(f()),
        delay: (_s: number, f: () => unknown) => queued.push(f),
    }
    const load = createLoader(
        root,
        { '@opencode/ui': ui, '@opencode/plugin': { defineWindow: (f: Function) => f } },
        task,
    )
    let saved: any = structuredClone(options.seed || {})
    const layoutBounds: Record<string, Rect> = {
        sidebar: { x: 0, y: 0, width: 260, height: 800 },
        sidebarContent: { x: 11, y: 48, width: 238, height: 700 },
        sidebarSections: { x: 11, y: 64, width: 238, height: 160 },
        sessionHeader: { x: 280, y: 40, width: 920, height: 48 },
        timelineViewport: { x: 280, y: 88, width: 920, height: 152 },
        timelineFrame: { x: 280, y: 88, width: 920, height: 152 },
        timelineContent: { x: 380, y: 100, width: 720, height: 140 },
        composer: { x: 300, y: 300, width: 800, height: 48 },
        composerDock: { x: 280, y: 360, width: 920, height: 120 },
        ...(options.bounds || {}),
    }
    const layoutChanged = signal()
    const services: Services = {
        System: { Now: () => 100000, UtcOffset: () => 0 },
        I18n: mockI18n(),
        Servers: { Current: () => 'local', Changed: signal() },
        Server: {
            OnEvent: signal,
            CanWrite: () => true,
            IsLive: () => true,
            EncodeUri: encodeURIComponent,
            RequestAsync: async (m: string, p: string, b: unknown, opt: unknown) => {
                if (m !== 'GET') {
                    writes.push([m, p, b, opt])
                    return { ok: true }
                }
                return {
                    ok: true,
                    json:
                        p === '/api/project'
                            ? [{ id: 'p', canonical: 'D:/demo' }]
                            : {
                                  data: [
                                      { id: 'a', projectID: 'p', time: { created: 1, updated: 2 }, title: 'Demo' },
                                      { id: 'b', time: {}, title: 'Chat' },
                                  ],
                              },
                }
            },
        },
        Sessions: { List: () => [], Routed: () => null, Changed: signal(), RoutedChanged: signal() },
        Tabs: {
            Changed: signal(),
            Open: (x: object) => {
                opened.push(x)
                return 't'
            },
        },
        Store: (() => {
            const handles: Record<string, { Get: () => unknown; Set: (x: any) => unknown; Changed: object }> = {}
            return {
                Value: (name: string, initial: unknown) => {
                    if (handles[name]) return handles[name]
                    if (name === 'preferences')
                        return (handles[name] = {
                            Get: () => saved,
                            Set: (x: object) => {
                                saved = x
                            },
                            Changed: signal(),
                        })
                    let value = structuredClone(options.stores?.[name] ?? initial)
                    const changed = signal()
                    return (handles[name] = {
                        Get: () => value,
                        Set: (x: unknown) => {
                            value = x
                            changed.Fire(x)
                        },
                        Changed: changed,
                    })
                },
            }
        })(),
        Timeline: {
            Turns: () => [],
            ActiveMessage: () => null,
            Changed: signal(),
            ActiveMessageChanged: signal(),
        },
        Windows: { ParentBounds: () => ({ width: 1200 }) },
        Toast: { Show: () => {} },
        Dialog: { ConfirmAsync: async () => true },
        App: { Route: () => ({ kind: 'session' }) },
        Layout: {
            Narrow: () => false,
            Bounds: (region: string) => {
                const rect = layoutBounds[region]
                return rect ? { ...rect } : null
            },
            BoundsChanged: layoutChanged,
        },
    }
    const ctx: Record<string, Function> = {
        CreateSignal: signal,
        CreateEditor: () => {
            let text = ''
            const Changed = signal()
            return {
                Focus() {},
                Text: () => text,
                SetText: (s: string) => {
                    text = s
                    Changed.Fire(s)
                },
                Changed,
                KeyPressed: signal(),
                Version: Changed.Version,
            }
        },
        GetService: (k: string) => services[k],
        AddSlot: (s: { at: string }) => (slots[s.at] = s),
        AddSettingsPage: (s: { id: string }) => (pages[s.id] = s),
    }
    let modal: string | null = null
    ctx.AddDialog = (s: { id: string }) => (pages[s.id] = s)
    services.Dialog.Open = (id: string) => {
        modal = id
    }
    services.Dialog.Close = () => {
        modal = null
    }
    options.beforeInit?.(services)
    load('./init').default(ctx)
    const memoCache = new Map()
    const view = {
        Memo: (k: string, v: unknown, f: Function) => {
            if (!options.cacheMemo) return f()
            const old = memoCache.get(k)
            if (old?.v === v) return old.node
            const node = f()
            memoCache.set(k, { v, node })
            return node
        },
    }
    function flat(node: Node): Node[] {
        if (!node) return []
        const children =
            node.kind === 'virtualList'
                ? Array.from({ length: node.count }, (_, i) => node.renderRow(i))
                : node.children || []
        return [node, ...children.flatMap(flat)]
    }
    const render = (name = 'sidebar.section', props = {}) => flat((slots[name] || pages[name]).render(view, props))
    const ready = Promise.all(jobs.slice())
    const flush = () => Promise.all(jobs.slice())
    async function tick() {
        for (const f of queued.splice(0)) jobs.push(f())
        await flush()
    }
    const setBounds = (region: string, rect: Rect | null) => {
        if (rect == null) delete layoutBounds[region]
        else layoutBounds[region] = { ...rect }
        layoutChanged.Fire({ region, bounds: rect == null ? undefined : { ...rect } })
    }
    const clearBounds = (region: string) => setBounds(region, null)
    return {
        render,
        load,
        opened,
        writes,
        services,
        slots,
        ready,
        flush,
        tick,
        setBounds,
        clearBounds,
        pendingDelays: () => queued.length,
        prefs: () => saved,
        bounds: () => structuredClone(layoutBounds),
        dialog: () => (modal ? render(modal) : []),
        dismiss: () => {
            pages[modal!].onDismiss()
            modal = null
        },
    }
}
export { fixture }
