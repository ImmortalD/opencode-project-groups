import { required } from '../helpers/required.ts'
import type { App, MenuItem, MenuSpec } from '../helpers/fixture.ts'
import test from 'node:test'
import assert from 'node:assert/strict'
import { fixture } from '../helpers/fixture.ts'
function batchAction(
    app: App,
    id: string | null,
    key = 'batch-toolbar',
    inspect: (items: MenuItem[]) => void = () => {},
) {
    app.services.Menu = {
        OpenAsync: async (spec: MenuSpec) => {
            inspect(spec.items)
            return id
        },
    }
    return required(app.render().find((n) => n.key === key)).onContextMenu({ x: 10, y: 12 })
}
test('Group and project batches target only search matches and restore filters and folds on exit', async () => {
    const app = fixture({
        cacheMemo: true,
        seed: { config: { projects: { maxRows: 1 } } },
        beforeInit(s) {
            s.Tabs.List = () => ['Demo', 'demo', 'Different'].map((title) => ({
                id: title, title, kind: 'draft', directory: 'D:/demo', server: 'local',
            }))
        },
    })
    await app.ready
    const get = (key: string) => required(app.render().find((n) => n.key === key))
    const start = (name: string) => required(app.render().find((n) => n.label === name + ' · 批量选择')).onPress()
    get('search-Cc').onPress()
    get('search-.*').onPress()
    get('sidebar-search').editor.SetText('^Demo$')
    get('recent').onPress()
    start('demo')
    assert.ok(get('local:project:p-local:a'))
    assert.ok(get('local:project:p-draft-Demo'))
    assert.ok(!app.render().some((n) => n.key === 'local:project:p-draft-demo'))
    await batchAction(app, 'all')
    assert.ok(app.render().some((n) => n.text === 'demo · 已选 2 个会话'))
    await batchAction(app, 'unread')
    assert.deepEqual(Object.keys(app.prefs().flags).sort(), ['local:a', 'local:draft-Demo'])
    await batchAction(app, 'exit')
    assert.equal(get('sidebar-search').editor.Text(), '^Demo$')
    assert.ok(!app.render().some((n) => n.key === 'recent-local:a'))
    start('项目')
    await batchAction(app, 'all')
    assert.ok(app.render().some((n) => n.text === '项目 · 已选 2 个会话'))
    await batchAction(app, 'exit')
    get('sidebar-search').editor.SetText('[')
    assert.ok(!app.render().some((n) => n.label?.endsWith(' · 批量选择')))
})

test('Live batch search drops excluded selections even after clearing the query', async () => {
    const app = fixture({ cacheMemo: true, beforeInit(s) {
        s.Tabs.List = () => [{ id: 't', kind: 'draft', title: 'demo', server: 'local', directory: 'D:/demo' }]
    } })
    await app.ready
    const get = (key: string) => required(app.render().find((n) => n.key === key))
    required(app.render().find((n) => n.label === '最近 · 批量选择')).onPress()
    await batchAction(app, 'all')
    get('sidebar-search').editor.SetText('Demo')
    assert.ok(get('recent-draft-t'))
    get('search-Cc').onPress()
    assert.ok(!app.render().some((n) => n.key === 'recent-draft-t'))
    get('sidebar-search').onSubmit()
    assert.deepEqual(app.opened, [])
    get('search-×').onPress()
    assert.ok(get('recent-draft-t'))
    assert.ok(app.render().some((n) => n.text === '最近 · 已选 1 个会话'))
    await batchAction(app, 'unread')
    assert.deepEqual(Object.keys(app.prefs().flags), ['local:a'])
    get('sidebar-search').editor.SetText('changed')
    await batchAction(app, 'exit')
    assert.equal(get('sidebar-search').editor.Text(), 'changed')
})

test('Batch deletion rechecks titles after confirmation and skips renamed sessions', async () => {
    let title = 'Demo'
    const app = fixture({
        beforeInit(s) {
            s.Sessions.List = () => [{ id: 'a', serverId: 'local', projectId: 'p', title }]
            s.Dialog.ConfirmAsync = async () => {
                title = 'Other'
                return true
            }
        },
    })
    await app.ready
    required(app.render().find((n) => n.key === 'sidebar-search')).editor.SetText('Demo')
    required(app.render().find((n) => n.label === '最近 · 批量选择')).onPress()
    await batchAction(app, 'all')
    assert.ok(app.render().some((n) => n.text === '最近 · 已选 1 个会话'))
    await batchAction(app, 'delete')
    assert.deepEqual(app.writes, [])
})

for (const action of ['delete', 'archive'])
    test(`Batch ${action} stops after a server round trip during the first request`, async () => {
        let current = 'local'
        const app = fixture({
            beforeInit: (s) => {
                s.Servers.Current = () => current
                s.Dialog.ConfirmAsync = async () => true
                const request = s.Server.RequestAsync
                s.Server.RequestAsync = async (method: string, path: string, body: unknown, options: unknown) => {
                    const result = await request(method, path, body, options)
                    if (method === 'GET') {
                        if (result.json.data) result.json.data[1].projectID = 'p'
                    } else {
                        current = 'remote'
                        s.Servers.Changed.Fire()
                        current = 'local'
                        s.Servers.Changed.Fire()
                    }
                    return result
                }
            },
        })
        await app.ready
        required(app.render().find((n) => n.label === '项目 · 批量选择')).onPress()
        await batchAction(app, 'all')
        assert.ok(app.render().some((n) => n.text === '项目 · 已选 2 个会话'))
        await batchAction(app, action)
        assert.deepEqual(
            app.writes.map(([, path]) => path),
            ['/api/session/a'],
        )
    })
test('Exit follows a separator after Delete and works with no selection or via Escape', async () => {
    const app = fixture()
    await app.ready
    required(app.render().find((n) => n.label === '项目 · 批量选择')).onPress()
    const row = 'local:project:p-local:a'
    assert.ok(!app.render().some((n) => ['全选', '完成', '标为已读', '归档', '删除', '退出'].includes(n.text)))
    await batchAction(app, null, row, (items) => {
        const actions = items.filter((i) => i.id)
        assert.deepEqual(
            actions.map((i) => i.title),
            ['全选', '标为已读', '标为未读', '归档', '删除', '退出'],
        )
        assert.ok(actions.slice(1, -1).every((i) => i.enabled === false))
        assert.equal(items.at(-2)?.kind, 'separator')
        assert.notEqual(items.at(-1)?.enabled, false)
    })
    assert.ok(app.render().some((n) => n.text === '项目 · 已选 0 个会话'))
    required(app.render().find((n) => n.key === row)).onPress()
    await batchAction(app, null, row, (items) => assert.equal(items[0].title, '取消全选'))
    assert.ok(app.render().some((n) => n.text === '项目 · 已选 1 个会话'))
    await batchAction(app, 'all')
    assert.ok(app.render().some((n) => n.text === '项目 · 已选 0 个会话'))
    required(app.render().find((n) => n.keys?.includes('Escape') && n.onKey)).onKey({ keyName: 'Escape' })
    assert.ok(!app.render().some((n) => n.key === 'batch-toolbar'))
})
test('Project-wide archive confirms the selected count and targets the correct server', async () => {
    const app = fixture()
    await app.ready
    let confirmation: { title: string } | undefined
    app.services.Dialog.ConfirmAsync = async (spec: { title: string }) => {
        confirmation = spec
        return true
    }
    required(app.render().find((n) => n.label === '项目 · 批量选择')).onPress()
    assert.ok(app.render().some((n) => n.key === 'sidebar-search'))
    await batchAction(app, 'all')
    await batchAction(app, 'archive')
    assert.match(required(confirmation).title, /1 个会话/)
    assert.deepEqual(app.writes, [['PATCH', '/api/session/a', { archived: true }, { server: 'local' }]])
    await batchAction(app, 'exit')
    assert.ok(!app.render().some((n) => n.key === 'batch-toolbar'))
})
test('Deletion skips sessions that leave Unread during confirmation', async () => {
    let data = [{ id: 'a', projectID: 'p', time: { created: 1, updated: 2, idle: 5, viewed: 1 }, title: 'U' }]
    let finish!: (confirmed: boolean) => void,
        writes: unknown[][] = []
    const app = fixture({
        beforeInit: (s) => {
            s.Server.RequestAsync = async (m: string, p: string, b: unknown, opt: unknown) => {
                if (m !== 'GET') {
                    writes.push([m, p, b, opt])
                    return { ok: true }
                }
                return { ok: true, json: p === '/api/project' ? [{ id: 'p', canonical: 'D:/demo' }] : { data } }
            }
            s.Dialog.ConfirmAsync = () => new Promise((r) => (finish = r))
        },
    })
    await app.ready
    required(app.render().find((n) => n.label === '未读 · 批量选择')).onPress()
    await batchAction(app, 'all')
    const pending = batchAction(app, 'delete')
    await Promise.resolve()
    data = [{ id: 'a', projectID: 'p', time: { created: 1, updated: 2, idle: 5, viewed: 5 }, title: 'U' }]
    app.services.Sessions.RoutedChanged.Fire()
    await app.tick()
    app.render()
    finish(true)
    await pending
    assert.deepEqual(writes, [])
})
test('Failed actions stay selected as the visible list shrinks', async () => {
    let finish!: (confirmed: boolean) => void
    const app = fixture({
        seed: { config: { projects: { maxRows: 1 } } },
        beforeInit: (s) => {
            s.Server.RequestAsync = async (m: string, p: string, b: unknown, opt: unknown) => {
                if (m === 'GET')
                    return {
                        ok: true,
                        json:
                            p === '/api/project'
                                ? [{ id: 'p', canonical: 'D:/demo' }]
                                : {
                                      data: [
                                          {
                                              id: 'a',
                                              projectID: 'p',
                                              time: { created: 2, updated: 2 },
                                              title: 'A',
                                          },
                                          {
                                              id: 'b',
                                              projectID: 'p',
                                              time: { created: 1, updated: 1 },
                                              title: 'B',
                                          },
                                      ],
                                  },
                    }
                app.writes.push([m, p, b, opt])
                return { ok: p !== '/api/session/b' }
            }
            s.Dialog.ConfirmAsync = () => new Promise((r) => (finish = r))
        },
    })
    await app.ready
    required(app.render().find((n) => n.label === 'demo · 批量选择')).onPress()
    required(app.render().find((n) => n.label === '全部')).onPress()
    await batchAction(app, 'all')
    const pending = batchAction(app, 'archive')
    await Promise.resolve()
    const filter = app.render().find((n) => n.label === '回到首屏')
    assert.ok(filter)
    assert.equal(filter.disabled, true)
    filter.onPress()
    app.render()
    finish(true)
    await pending
    const all = app.render().find((n) => n.text === '全部')
    if (all) {
        all.onPress()
        app.render()
    }
    const rows = app.render().filter((n) => n.key?.endsWith('-local:b'))
    const check = rows.flatMap((r) => r.children || []).find((n) => n.kind === 'checkbox')
    assert.equal(check?.checked, true)
    assert.equal(app.writes.length, 2)
})
test('Project menus open folders, copy paths and close projects without acting on cancellation', async () => {
    const path = 'D:\\工作 目录\\A & B',
        calls: unknown[] = [],
        messages: string[] = []
    const app = fixture({
        seed: { config: { projects: { showEmptyProjects: true } } },
        beforeInit: (s) => {
            s.Server.RequestAsync = async (_: string, url: string) => ({
                ok: true,
                json:
                    url === '/api/project'
                        ? [
                              { id: 'p', canonical: 'D:/demo' },
                              { id: 'q', canonical: path },
                          ]
                        : { data: [] },
            })
        },
    })
    await app.ready
    app.services.Process = {
        Spawn: (spec: object) => {
            calls.push(spec)
            return {}
        },
    }
    app.services.Server.IsLocal = () => true
    app.services.System.CopyText = (value: string) => calls.push(value)
    app.services.Toast.Show = ({ title }: { title: string }) => messages.push(title)
    let choice: string
    app.services.Menu = {
        OpenAsync: async ({ items, x, y }: MenuSpec) => {
            assert.deepEqual([x, y], [20, 30])
            assert.deepEqual(
                items.map((i) => i.title || i.kind),
                ['文件资源管理器', 'separator', '复制路径', 'separator', '关闭'],
            )
            return items.find((i) => i.title === choice)?.id
        },
    }
    const row = (id: string) =>
        app.render().find((n) => n.kind === 'frame' && n.children?.[0]?.key === 'local:project:' + id)
    for (const id of ['p', 'q']) assert.equal(typeof row(id)?.onContextMenu, 'function')
    for (choice of ['取消', '文件资源管理器', '复制路径']) await required(row('q')).onContextMenu({ x: 20, y: 30 })
    assert.deepEqual(calls, [{ program: 'explorer.exe', args: [path + '\\.'] }, path])
    assert.deepEqual(messages, ['已复制项目路径'])
    app.services.Server.IsLocal = () => false
    choice = '文件资源管理器'
    await required(row('q')).onContextMenu({ x: 20, y: 30 })
    assert.equal(calls.length, 2)
    app.services.Server.IsLocal = () => true
    app.services.Process.Spawn = () => null
    choice = '文件资源管理器'
    await required(row('p')).onContextMenu({ x: 20, y: 30 })
    assert.match(required(messages.at(-1)), /无法打开/)
})
for (const [action, expected] of [
    ['close', ['b']],
    ['others', ['a', 'c']],
    ['below', ['c']],
    ['project', ['a', 'b', 'c']],
] as [string, string[]][]) {
    test('Closing follows project order and leaves other projects and servers intact: ' + action, async () => {
        const closed: string[] = []
        const app = fixture({
            seed: { config: { projects: { maxRows: 2 } } },
            beforeInit: (s) => {
                const data = ['a', 'b', 'c', 'd'].map((id, i) => ({
                    id,
                    projectID: id === 'd' ? 'q' : 'p',
                    time: { updated: 10 - i },
                }))
                s.Server.RequestAsync = async (method: string, url: string) => {
                    assert.equal(method, 'GET')
                    return {
                        ok: true,
                        json:
                            url === '/api/project'
                                ? [
                                      { id: 'p', canonical: 'D:/demo' },
                                      { id: 'q', canonical: 'D:/other' },
                                  ]
                                : { data },
                    }
                }
                s.Tabs.List = () => [
                    ...['d', 'c', 'a'].map((id) => ({ id, sessionId: id, server: 'local' })),
                    { id: 'remote', sessionId: 'c', server: 'remote' },
                    { id: 'draft', server: 'local', directory: 'D:\\demo' },
                ]
                s.Tabs.Close = (id: string) => closed.push(id)
                s.Menu = { OpenAsync: async () => (action === 'project' ? 'close-project' : action) }
            },
        })
        await app.ready
        const get = (key: string) => app.render().find((n) => n.key === key)
        await required(
            get(action === 'project' ? 'menu-local:project:p' : 'local:project:p-local:b'),
        ).onContextMenu({})
        assert.deepEqual(
            closed.sort(),
            expected.filter((id) => id !== 'b').concat(action === 'project' ? ['draft'] : []),
        )
        for (const id of ['a', 'b', 'c', 'd'])
            assert.equal(!!get('recent-local:' + id), !expected.includes(id), id)
        assert.equal(!!get('local:project:p'), action !== 'project')
        assert.ok(get('local:project:q-local:d'))
        app.services.Sessions.RoutedChanged.Fire({ id: expected[0], projectId: 'p', serverId: 'local' })
        assert.ok(get('recent-local:' + expected[0]))
        assert.ok(get('local:project:p'))
    })
}
test('Copy, mark unread and pin affect only the targeted session', async () => {
    const app = fixture()
    await app.ready
    let action: string, copy
    app.services.Menu = { OpenAsync: async () => action }
    app.services.System.CopyText = (x: string) => (copy = x)
    for (action of ['copy-id', 'unread', 'pin'])
        await required(app.render().find((n) => n.key === 'recent-local:a')).onContextMenu({ x: 1, y: 1 })
    assert.equal(copy, 'a')
    assert.ok(app.prefs().flags['local:a'].pin)
    assert.ok(app.render().some((n) => n.key === 'unread-local:a'))
    assert.equal(app.writes.length, 0)
})
