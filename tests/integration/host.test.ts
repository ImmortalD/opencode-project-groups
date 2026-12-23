import test from 'node:test'
import assert from 'node:assert/strict'
import { load } from '../helpers/loader.ts'
const { groups } = load('./core/groups')
const { connect } = load('./services/host')
import { fixture } from '../helpers/fixture.ts'
function statusHost(data: object[], known: object[] = [], now = () => 100) {
    const listeners: { prefix: string; f: Function }[] = [],
        calls: string[] = []
    let changes = 0
    const services = {
        Servers: { Current: () => 'local' },
        Sessions: { List: () => known, Routed: () => null },
        System: { Now: now },
        Server: {
            OnEvent: (prefix: string) => ({ Connect: (f: Function) => listeners.push({ prefix, f }) }),
            RequestAsync: async (_: string, path: string) => {
                calls.push(path)
                return { ok: true, json: path === '/api/project' ? [] : { data } }
            },
        },
    }
    const host = connect({ GetService: (k: keyof typeof services) => services[k] }, () => changes++)
    function emit(type: string, data: object, serverId = 'local') {
        for (const { prefix, f } of listeners) if (type.startsWith(prefix)) f({ type, data, serverId })
    }
    const flags = () =>
        host
            .snapshot()
            .sessions.map((x: { id: string; pending: boolean; error: boolean }) => [x.id, x.pending, x.error])
    return { host, emit, flags, calls, changes: () => changes }
}
test('再次对话从零计时，列表先于变更通知更新也不计入空闲时间', async () => {
    let now = 90000
    const session = { id: 'a', serverId: 'local', busy: false }
    const { host } = statusHost([{ id: 'a', time: { busy: 10000, idle: 20000 } }], [session], () => now)
    await host.refresh()
    const row = () => host.snapshot().sessions[0]
    session.busy = true
    assert.equal(row().started, now)
    assert.equal(row().duration, undefined)
    now += 2000
    assert.equal(host.observe(session), true)
    assert.equal(host.observe(session), false)
    assert.equal(now - row().started, 2000)
    session.busy = false
    host.observe(session)
    assert.equal(row().duration, 2000)
    now += 60000
    session.busy = true
    host.observe(session)
    assert.equal(row().started, now)
})

test('上一轮的忙碌快照迟到时不覆盖本轮起点，加载时已运行的会话保留真实时间', async () => {
    let now = 20000
    const session = { id: 'a', serverId: 'local', busy: true }
    const { host } = statusHost([{ id: 'a', time: { busy: 10000 } }], [session], () => now)
    await host.refresh()
    const start = () => host.snapshot().sessions[0].started
    assert.equal(start(), 10000)
    session.busy = false
    host.observe(session)
    const pending = host.refresh()
    now = 90000
    session.busy = true
    host.observe(session)
    await pending
    assert.equal(start(), 90000)
})

test('会话列表只统计已失败的运行，忙碌、被打断及旧数据不算错误', async () => {
    const h = statusHost([
        { id: 'a', outcome: 'failed' },
        { id: 'b', outcome: 'interrupted' },
        { id: 'c', time: { busy: 2, idle: 1 }, outcome: 'failed' },
        { id: 'd' },
    ])
    await h.host.refresh()
    assert.deepEqual(h.flags(), [
        ['a', false, true],
        ['b', false, false],
        ['c', false, false],
        ['d', false, false],
    ])
    assert.deepEqual(h.calls, ['/api/project', '/api/session?archived=false&limit=100'])
})
test('GUI 实时状态覆盖旧结果，回答、恢复及重试时立即清除标记', async () => {
    const s: { id: string; serverId: string; busy: boolean; status?: string } = {
        id: 'a',
        serverId: 'local',
        busy: true,
    }
    const h = statusHost([{ id: 'a', outcome: 'failed' }], [s])
    await h.host.refresh()
    for (const status of ['waiting-permission', 'waiting-question', 'busy', 'error', 'idle']) {
        s.status = status
        s.busy = !['error', 'idle'].includes(status)
        h.host.observe(s)
        assert.deepEqual(h.flags(), [['a', status.startsWith('waiting-'), status === 'error']])
    }
})
test('旧宿主按请求分别解除授权和表单，忽略其他服务器，运行结束清空等待', async () => {
    const h = statusHost([{ id: 'a' }], [{ id: 'a', serverId: 'local', busy: false }])
    await h.host.refresh()
    const data = { sessionID: 'a', id: 'f' }
    h.emit('permission.asked', { ...data, id: 'p' })
    h.emit('form.created', { form: data })
    h.emit('permission.replied', { sessionID: 'a', requestID: 'p' })
    h.emit('form.cancelled', data, 'remote')
    assert.deepEqual(h.flags(), [['a', true, false]])
    h.emit('form.replied', data)
    assert.deepEqual(h.flags(), [['a', false, false]])
    h.emit('form.created', { form: data })
    h.emit('form.cancelled', data)
    assert.deepEqual(h.flags(), [['a', false, false]])
    h.emit('permission.asked', data)
    assert.deepEqual(h.flags(), [['a', true, false]])
    h.emit('session.execution.failed', data)
    assert.deepEqual(h.flags(), [['a', false, true]])
    h.emit('session.execution.started', data)
    assert.deepEqual(h.flags(), [['a', false, false]])
    assert.ok(h.changes() > 1)
    assert.equal(h.calls.length, 2)
})
test('scratch 内部标识不进入项目、最近，支持无项目搜索', () => {
    const id = 'scratch-5f6ec011-61dd-4cea-8576-3e85315e9c7a'
    const snap = { server: 'local', projects: [{ id }], sessions: [{ id: 'x', title: 'chat', projectId: id }] }
    const g = groups(snap)
    assert.deepEqual([g.projects.length, g.recent.length, g.chats.length], [0, 0, 1])
    assert.equal(load('./core/query').search(snap, { scope: 2, text: 'chat' }).rows.length, 1)
})

test('项目按 ID 隔离，保留空项目，对话不进入最近', () => {
    const g = groups({
        server: 'local',
        projects: [
            { id: '1', name: '同名' },
            { id: '2', name: '同名' },
        ],
        sessions: [
            { id: 'a', projectId: '1' },
            { id: 'a', serverId: 'other' },
            { id: 'b', busy: true },
            { id: 'c', parentId: 'a' },
        ],
    })
    assert.deepEqual(
        g.recent.map((x: { key: string }) => x.key),
        ['local:a'],
    )
    assert.equal(g.projects.length, 2)
    assert.deepEqual(g.projects[1].children, [])
    assert.equal(g.chats.length, 1)
    assert.equal(g.chats[0].key, g.running[0].key)
})

test('另一服务器的同名活动会话不能清除本服务器未读', async () => {
    const app = fixture()
    await app.ready
    const { Sessions } = app.services
    Sessions.Routed = () => ({ id: 'a', serverId: 'remote' })
    Sessions.List = () => [{ id: 'a', serverId: 'local', busy: false, updated: 3, title: 'Demo', projectId: 'p' }]
    Sessions.Changed.Fire({ id: 'a', serverId: 'local', busy: true })
    Sessions.Changed.Fire({ id: 'a', serverId: 'local', busy: false })
    assert.ok(app.render().some((n) => n.key === 'unread-local:a'))
})
test('新建对话先获取 scratch 目录，再打开无项目草稿', async () => {
    const calls: { method: string; path: string; opts: unknown }[] = [],
        opened: object[] = []
    const services = {
        Servers: { Current: () => 'local' },
        Sessions: {},
        Tabs: {
            Open: (spec: object) => {
                opened.push(spec)
                return 'draft'
            },
        },
        Toast: { Show: () => {} },
        Server: {
            RequestAsync: async (method: string, path: string, _body: unknown, opts: unknown) => {
                calls.push({ method, path, opts })
                return { ok: true, json: { directory: 'D:/scratch/example' } }
            },
        },
    }
    const host = connect({ GetService: (k: keyof typeof services) => services[k] }, () => {})
    assert.equal(await host.createChat(), 'draft')
    assert.equal(calls[0].path, '/api/experimental/location/scratch')
    assert.equal(calls[0].method, 'POST')
    assert.deepEqual(opened, [{ server: 'local', directory: 'D:/scratch/example' }])
})
test('scratch 失败或服务器切换后不打开默认项目草稿', async () => {
    let server = 'local',
        release!: (data: { ok: boolean; json: object }) => void
    const opened = [],
        messages: string[] = []
    const services = {
        Servers: { Current: () => server },
        Sessions: {},
        Tabs: { Open: (spec: object) => opened.push(spec) },
        Toast: { Show: (x: { title: string }) => messages.push(x.title) },
        Server: { RequestAsync: async (): Promise<{ ok: boolean; json?: object }> => ({ ok: false }) },
    }
    const host = connect({ GetService: (k: keyof typeof services) => services[k] }, () => {})
    assert.equal(await host.createChat(), null)
    assert.equal(opened.length, 0)
    assert.equal(messages.length, 1)
    services.Server.RequestAsync = () =>
        new Promise((r) => {
            release = r
        })
    const pending = host.createChat()
    server = 'other'
    release({ ok: true, json: { directory: 'D:/scratch' } })
    assert.equal(await pending, null)
    assert.equal(opened.length, 0)
})
test('晚到的项目不能污染新服务器，会话和草稿使用明确的服务器', async () => {
    let server = 'local',
        release!: () => void,
        opened
    const services = {
        Servers: { Current: () => server },
        Sessions: { List: () => [], Routed: () => null },
        Tabs: {
            Open: (x: object) => {
                opened = x
                return 'tab'
            },
        },
        Server: {
            RequestAsync: async (_: string, path: string, _body: unknown, opt: { server: string }) => {
                if (path === '/api/project' && opt.server === 'local')
                    await new Promise<void>((r) => (release = r))
                return {
                    ok: true,
                    json:
                        path === '/api/project'
                            ? [{ id: opt.server, canonical: 'D:/proj' }]
                            : { data: [{ id: 'a', time: { idle: 7, viewed: 1 } }] },
                }
            },
        },
    }
    const host = connect({ GetService: (k: keyof typeof services) => services[k] }, () => {})
    const old = host.refresh()
    server = 'remote'
    await host.refresh()
    release()
    await old
    const snap = host.snapshot()
    assert.equal(snap.server, 'remote')
    assert.equal(snap.projects[0].id, 'remote')
    assert.equal(snap.sessions[0].unread, true)
    host.open(snap.sessions[0])
    assert.deepEqual(opened, { server: 'remote', sessionId: 'a' })
    host.create(snap.projects[0])
    assert.deepEqual(opened, { server: 'remote', directory: 'D:/proj' })
})
