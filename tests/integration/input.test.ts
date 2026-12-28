import { required } from '../helpers/required.ts'
import type { Node, MenuItem, MenuSpec } from '../helpers/fixture.ts'
import test from 'node:test'
import assert from 'node:assert/strict'
import { fixture } from '../helpers/fixture.ts'

function descendants(node: Node): Node[] {
    return [node, ...(node.children || []).filter(Boolean).flatMap(descendants)]
}
function hasPencil(nodes: Node[], key: string) {
    const row = nodes.find((n) => n.key === key)
    const color = key.includes(':project:') ? '#941aff' : '#a855f7'
    return !!row && descendants(row).some((n) => isPencil(n, color))
}
function isPencil(n: Node, color: string) {
    return n.kind === 'canvas' && n.w === 14 && n.shapes[0]?.stroke === color &&
        n.shapes[0].d === 'M12 20h9 M16.5 3.5a2.12 2.12 0 0 1 3 3L7 19l-4 1 1-4Z'
}
function hasSummary(nodes: Node[], key: string, name: string) {
    const header = required(nodes.find((n) => n.key === key))
    return descendants(header).some(
        (n) => n.text === name || (typeof n.help === 'string' && n.help.includes(name)),
    )
}
function inputStore(app: ReturnType<typeof fixture>) {
    return app.services.Store.Value('input', []) as { Get: () => string[]; Set: (x: string[]) => void }
}

test('Restart restores all typing indicators and counts from Store', async () => {
    const app = fixture({ stores: { input: ['local:a'] } })
    await app.ready
    const nodes = app.render()
    assert.equal(hasPencil(nodes, 'recent-local:a'), true)
    assert.equal(hasPencil(nodes, 'local:project:p-local:a'), true)
    assert.equal(hasPencil(nodes, 'chats-local:b'), false)
    assert.equal(hasSummary(nodes, 'recent', '正在输入'), true)
    assert.equal(hasSummary(nodes, 'local:project:p', '正在输入'), true)
    assert.equal(hasSummary(nodes, 'chats', '正在输入'), false)
    // Running has no typing counter.
    assert.equal(hasSummary(nodes, 'running', '正在输入'), false)
})

test('Composer changes persist immediately, redraw only on transitions and resync on session switches', async () => {
    const handlers: { text?: Function; submitted?: Function; tabs?: Function } = {}
    let empty = true,
        activeId = 'a'
    const app = fixture({
        cacheMemo: true,
        beforeInit: (s) => {
            s.Sessions.Routed = () => ({ id: activeId, serverId: 'local' })
            s.Tabs.List = () => [
                { id: 'tab', kind: 'session', server: 'local', sessionId: activeId, active: true },
            ]
            s.Tabs.Changed = {
                Connect: (fn: Function) => {
                    handlers.tabs = fn
                },
            }
            s.Composer = {
                Active: () => true,
                IsEmpty: () => empty,
                TextChanged: {
                    Connect: (fn: Function) => {
                        handlers.text = fn
                    },
                },
                Submitted: {
                    Connect: (fn: Function) => {
                        handlers.submitted = fn
                    },
                },
            }
        },
    })
    await app.ready
    const store = inputStore(app)
    assert.ok(handlers.text)
    assert.ok(handlers.submitted)
    assert.ok(handlers.tabs)
    assert.equal(hasPencil(app.render(), 'recent-local:a'), false)
    assert.deepEqual(store.Get(), [])

    empty = false
    handlers.text!('hello')
    assert.equal(hasPencil(app.render(), 'recent-local:a'), true)
    assert.deepEqual(store.Get(), ['local:a'])

    const before = app.pendingDelays()
    const first = app.render()[0]
    handlers.text!('hello again')
    assert.equal(app.pendingDelays(), before, '继续输入不额外调度或重绘')
    assert.equal(app.render()[0], first, '布尔值未翻转时不触发重绘')
    assert.deepEqual(store.Get(), ['local:a'])

    empty = true
    handlers.text!('')
    assert.equal(hasPencil(app.render(), 'recent-local:a'), false)
    assert.deepEqual(store.Get(), [])

    activeId = 'b'
    empty = false
    app.services.Sessions.RoutedChanged.Fire({ id: 'b', serverId: 'local' })
    await app.tick()
    assert.equal(hasPencil(app.render(), 'chats-local:b'), true)
    assert.equal(hasPencil(app.render(), 'recent-local:a'), false)
    assert.deepEqual(store.Get(), ['local:b'])

    activeId = 'a'
    empty = false
    handlers.text!('draft')
    assert.equal(hasPencil(app.render(), 'recent-local:a'), true)
    assert.deepEqual(store.Get(), ['local:a', 'local:b'])
    handlers.submitted!({})
    assert.equal(hasPencil(app.render(), 'recent-local:a'), false, '提交后立即清除')
    assert.deepEqual(store.Get(), ['local:b'])
    empty = true
    await app.tick()
    assert.equal(hasPencil(app.render(), 'recent-local:a'), false)
    assert.equal(hasPencil(app.render(), 'chats-local:b'), true, '其他会话的草稿保持不变')
    assert.deepEqual(store.Get(), ['local:b'])
})

test('Shared Store propagates typing state across windows', async () => {
    const app = fixture()
    await app.ready
    assert.equal(hasPencil(app.render(), 'chats-local:b'), false)
    const store = inputStore(app)
    store.Set(['local:a', 'local:b'])
    assert.equal(hasPencil(app.render(), 'recent-local:a'), true)
    assert.equal(hasPencil(app.render(), 'chats-local:b'), true)
    store.Set(['local:b'])
    assert.equal(hasPencil(app.render(), 'recent-local:a'), false)
    assert.equal(hasPencil(app.render(), 'chats-local:b'), true)
})

test('Typing priority works in session order, settings and quick menus', async () => {
    const app = fixture({
        stores: { input: ['local:b'] },
        seed: { config: { recent: { priority: ['input'] } } },
        beforeInit: (s) => {
            const read = s.Server.RequestAsync
            s.Server.RequestAsync = async (m: string, p: string, b: unknown, o: unknown) =>
                p.startsWith('/api/session?')
                    ? {
                          ok: true,
                          json: {
                              data: [
                                  { id: 'a', projectID: 'p', time: { created: 1, updated: 3000 }, title: '更新' },
                                  { id: 'b', projectID: 'p', time: { created: 1, updated: 1000 }, title: '较早' },
                              ],
                          },
                      }
                    : read(m, p, b, o)
        },
    })
    await app.ready
    const order = () => {
        const keys = app.render().map((n) => n.key)
        return keys.indexOf('recent-local:b') - keys.indexOf('recent-local:a')
    }
    assert.ok(order() < 0, '正在输入的会话排在更早但未输入的会话前')
    const page = () => app.render('groups')
    required(page().find((n) => n.key === 'section-4')).onPress()
    const chip = () => page().find((n) => n.kind === 'checkbox' && n.text === '正在输入优先')
    assert.equal(required(chip()).checked, true)
    required(chip()).onChange({ checked: false })
    assert.deepEqual(app.prefs().config.recent.priority, [])
    assert.ok(order() > 0, '取消正在输入优先后按更新时间排序')

    let items: MenuItem[] = []
    app.services.Menu = {
        OpenAsync: async (spec: MenuSpec) => {
            items = spec.items
            return 'input'
        },
    }
    await required(app.render().find((n) => n.key === 'options-recent')).onPress()
    const priority = required(items.find((n) => n.title === '优先排序'))
    assert.ok(priority.children.some((n: any) => n.title === '正在输入优先'))
    assert.deepEqual(app.prefs().config.recent.priority, ['input'])
    assert.ok(order() < 0)
})

test('Drafts retain separate typing indicators, colors and counts across Projects and Recent', async () => {
    let active = 'one', empty = false
    const a = fixture({
        cacheMemo: true,
        beforeInit(s) {
            s.Tabs.List = () => ['one', 'two'].map((id) => ({
                id, kind: 'draft', server: 'local', directory: 'D:/demo', active: id === active,
            }))
            s.Composer = { Active: () => true, IsEmpty: () => empty }
        },
    })
    await a.ready
    await a.tick()
    active = 'two'
    a.services.Tabs.Changed.Fire()
    await a.tick()
    active = ''
    empty = true
    a.services.Tabs.Changed.Fire()
    await a.tick()
    const nodes = a.render()
    for (const key of ['local:project:p', 'recent', 'projects']) {
        assert.ok(hasSummary(nodes, key, '2 正在输入'))
        assert.ok(hasSummary(nodes, key, '3 会话'))
    }
    assert.ok(hasPencil(nodes, 'local:project:p-draft-one'))
    assert.ok(hasPencil(nodes, 'recent-draft-two'))
    active = 'one'
    a.services.Tabs.Changed.Fire()
    await a.tick()
    assert.equal(hasPencil(a.render(), 'local:project:p-draft-one'), false)
    assert.ok(hasPencil(a.render(), 'local:project:p-draft-two'))
    assert.deepEqual(inputStore(a).Get(), [])
})

test('Active standalone drafts display the typing indicator', async () => {
    let tabs: any[] = []
    let text: Function | undefined
    const a = fixture({
        beforeInit: (s) => {
            const read = s.Server.RequestAsync
            s.Server.RequestAsync = async (m: string, p: string, b: unknown, o: unknown) =>
                p === '/api/experimental/location/scratch'
                    ? { ok: true, json: { directory: 'D:/scratch' } }
                    : read(m, p, b, o)
            s.Tabs.List = () => tabs
            s.Tabs.Open = () => {
                tabs = [{ id: 'draft-1', server: 'local', kind: 'draft', active: true }]
                return 'draft-1'
            }
            s.Tabs.Changed = { Connect: () => {} }
            s.Composer = {
                Active: () => true,
                IsEmpty: () => false,
                TextChanged: {
                    Connect: (fn: Function) => {
                        text = fn
                    },
                },
                Submitted: { Connect: () => {} },
            }
        },
    })
    await a.ready
    required(required(a.render().find((x) => x.key === 'chats')).children.find((x) => x?.text === '＋')).onPress()
    await a.flush()
    assert.ok(a.render().some((x) => x.key === 'chats-draft-draft-1'))
    assert.ok(text)
    text!('hi')
    const row = required(a.render().find((x) => x.key === 'chats-draft-draft-1'))
    assert.ok(descendants(row).some((n) => isPencil(n, '#a855f7')))
    assert.ok(descendants(row).some((n) => n.help === '正在输入' && n.label === '正在输入'))
})
