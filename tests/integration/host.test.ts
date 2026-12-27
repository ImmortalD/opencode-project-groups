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
test('展示快照复用时仍识别原地改名、同数量替换及提前到达的运行状态', async () => {
    const session = { id: 'a', serverId: 'local', title: 'one', busy: false }
    const { host } = statusHost([{ id: 'a' }], [session])
    await host.refresh()
    const first = host.snapshot(true)
    assert.equal(host.snapshot(true), first)
    assert.notEqual(host.snapshot(), first)
    session.title = 'two'
    assert.equal(host.snapshot(true).sessions[0].title, 'two')
    session.busy = true
    assert.equal(host.snapshot(true).sessions[0].started, 100)
    assert.equal(host.observe(session), true)
    session.id = 'b'
    assert.equal(host.snapshot(true).sessions.length, 2)
})
test('已展示的重复通知不触发刷新；状态更新与先于列表的改名通知不能丢失', async () => {
    const s = { id: 'a', serverId: 'local', busy: false, title: 'A', status: 'idle' }
    const { host, changes } = statusHost([{ id: 'a' }], [s])
    await host.refresh()
    const first = host.snapshot(true)
    const n = changes()
    for (let i = 0; i < 100; i++) host.observe({ ...s, version: i })
    assert.equal(changes(), n)
    assert.equal(host.snapshot(true), first)
    host.observe({ ...s, title: 'B' })
    host.snapshot(true)
    s.title = 'B'
    host.observe(s)
    assert.equal(host.snapshot(true).sessions[0].title, 'B')
    s.status = 'error'
    host.observe(s)
    assert.equal(host.snapshot(true).sessions[0].error, true)
    assert.equal(changes(), n + 3)
})
test('相同接口响应不重绘，时间、未读、项目归属、替换和宿主更新仍生效', async () => {
    const row = { id: 'a', title: 'A', projectID: 'p', time: { updated: 10, idle: 5, viewed: 0 } }
    const local = { id: 'b', serverId: 'local', title: 'B', busy: true }
    const { host, changes, calls } = statusHost([row], [local])
    await host.refresh()
    let last = host.snapshot(true)
    const baseline = changes()
    await host.refresh()
    assert.equal(calls.length, 4)
    assert.equal(changes(), baseline)
    assert.equal(host.snapshot(true), last)
    for (const change of [
        () => row.time.updated++,
        () => row.time.viewed = 5,
        () => row.title = 'renamed',
        () => row.projectID = 'other',
        () => row.id = 'c',
        () => local.title = 'local update',
    ]) {
        const n = changes()
        change()
        await host.refresh()
        assert.equal(changes(), n + 1)
        const next = host.snapshot(true)
        assert.notEqual(next, last)
        assert.deepEqual(next, host.snapshot())
        last = next
    }
})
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
test('主会话等待授权后切换问题仍冻结，恢复和结束耗时均扣除等待', async () => {
    let now = 35000
    const s = { id: 'a', serverId: 'local', busy: true, status: 'busy' }
    const { host } = statusHost([{ id: 'a', time: { busy: 10000 } }], [s], () => now)
    await host.refresh()
    const row = () => host.snapshot(true).sessions[0]
    const { counts, nextClockDelay } = load('./core/query')
    assert.equal(now - row().started, 25000)
    s.status = 'waiting-permission'
    host.observe(s)
    assert.equal(row().pausedMs, 25000)
    assert.equal(counts([row()]).running, 0)
    assert.equal(counts([row()]).pending, 1)
    assert.equal(nextClockDelay([row()], [{ duration: true, line: false }], now), null)
    now += 60000
    s.status = 'waiting-question'
    host.observe(s)
    assert.equal(row().pausedMs, 25000)
    now += 60000
    s.status = 'busy'
    host.observe(s)
    assert.equal(row().pausedMs, undefined)
    now += 5000
    assert.equal(now - row().started, 30000)
    s.busy = false
    s.status = 'idle'
    host.observe(s)
    assert.equal(row().duration, 30000)
    now += 10000
    s.busy = true
    s.status = 'busy'
    host.observe(s)
    assert.equal(row().started, now)
})
test('多层子代理等待时主计时增长；父子同时请求授权时只扣除父级等待', async () => {
    let now = 2000
    const s = { id: 'a', serverId: 'local', busy: true, status: 'busy' }
    const { host, emit } = statusHost([
        { id: 'a', time: { busy: 1000 } },
        { id: 'sub', parentID: 'a' },
        { id: 'child', parentID: 'sub' },
    ], [s], () => now)
    await host.refresh()
    const row = () => host.snapshot(true).sessions.find((r: { id: string }) => r.id === 'a')
    emit('permission.asked', { sessionID: 'child', id: 'p' })
    assert.equal(row().pending, true)
    assert.equal(row().pausedMs, undefined)
    assert.equal(groups(host.snapshot(true)).running.length, 1)
    now += 5000
    s.status = 'waiting-permission'
    host.observe(s)
    assert.equal(now - row().started, 6000)
    assert.equal(row().pausedMs, undefined)
    emit('permission.asked', { sessionID: 'a', id: 'q' })
    assert.equal(row().pausedMs, 6000)
    now += 20000
    emit('permission.replied', { sessionID: 'a', requestID: 'q' })
    assert.equal(row().pending, true)
    assert.equal(row().pausedMs, undefined)
    now += 3000
    assert.equal(now - row().started, 9000)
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
        System: { Now: () => 100 },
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
