import { required } from '../helpers/required.ts'
import type { Node, MenuItem, MenuSpec } from '../helpers/fixture.ts'
import test from 'node:test'
import assert from 'node:assert/strict'
import { load } from '../helpers/loader.ts'
import { fixture } from '../helpers/fixture.ts'
test('Status menus and settings hide irrelevant choices and page sizes stay local to each group', async () => {
    const app = fixture()
    await app.ready
    let menu: MenuItem[] = []
    app.services.Menu = {
        OpenAsync: async (spec: MenuSpec) => {
            menu = spec.items
            return 'sort2'
        },
    }
    await required(app.render().find((n) => n.key === 'options-unread')).onPress()
    assert.ok(!menu.some((n) => n.title === '优先排序'))
    assert.equal(required(menu.find((n) => n.title === '会话排序')).children.length, 4)
    const page = () => app.render('groups')
    required(page().find((n) => n.key === 'section-2')).onPress()
    assert.ok(!page().some((n) => ['优先排序', '运行小圈', '未读标记', '例外开关', '已读也显示'].includes(n.text)))
    assert.equal(required(page().find((n) => n.label === '会话排序')).value, '2')
    const max = required(page().find((n) => n.key === 'unread-maxRows-control'))
    assert.ok(max.w <= 80)
    assert.ok(!page().some((n) => n.key === 'unread-maxRows-presets'))
    const row = required(
        page().find(
            (n) => Array.isArray(n.children) && n.children.some((x) => x?.key === 'unread-maxRows-control'),
        ),
    )
    assert.deepEqual(
        row.children.map((n) => n.text),
        [undefined, '条'],
    )
    assert.ok(!page().some((n) => n.kind === 'select' && n.label === '最多显示'))
    let field = required(page().find((n) => n.key === 'unread-maxRows'))
    assert.equal(field.editor.Text(), '5')
    for (const bad of ['-5', '5a', ' 5', '1.2', '5中', '1e3', '+2', '10000']) {
        field.editor.SetText(bad)
        assert.equal(field.editor.Text(), '5')
    }
    field.editor.SetText('0')
    field.onSubmit()
    assert.equal(app.prefs().config.unread.maxRows, 5)
    field.editor.SetText('7')
    assert.equal(app.prefs().config.unread.maxRows, 7)
    field.onSubmit()
    assert.equal(app.prefs().config.unread.maxRows, 7)
    assert.equal(app.prefs().config.chats.maxRows, 5)
    const step = (key: string) => required(page().find((n) => n.key === 'unread-maxRows-' + key)).onPress()
    step('up')
    assert.equal(app.prefs().config.unread.maxRows, 8)
    step('down')
    assert.equal(field.editor.Text(), '7')
    field.editor.SetText('9999')
    step('up')
    assert.equal(field.editor.Text(), '9999')
    field.editor.SetText('1')
    step('down')
    assert.equal(field.editor.Text(), '1')
    required(page().find((x) => x.text === '恢复默认')).onPress()
    field = required(page().find((n) => n.key === 'unread-maxRows'))
    assert.equal(field.editor.Text(), '5')
})
test('Creation and update day filters save immediately and zero disables the limit', async () => {
    const app = fixture()
    await app.ready
    const page = () => app.render('groups')
    required(page().find((n) => n.key === 'section-4')).onPress()
    for (const key of ['updatedDays', 'createdDays']) {
        const id = 'recent-' + key
        const field = () => required(page().find((n) => n.key === id)).editor
        const step = (dir: string) => required(page().find((n) => n.key === id + '-' + dir)).onPress()
        assert.equal(field().Text(), '0')
        field().SetText('90')
        assert.equal(app.prefs().config?.recent?.[key] ?? 0, 90)
        const row = required(
            page().find((n) => Array.isArray(n.children) && n.children.some((x) => x?.key === id + '-control')),
        )
        assert.deepEqual(
            row.children.map((n) => n.text),
            [undefined, '天'],
        )
        assert.ok(!page().some((n) => n.key === id + '-presets'))
        step('up')
        assert.equal(field().Text(), '91')
        for (const bad of ['10000', '-1', '1.2', '3天', '9e2']) field().SetText(bad)
        assert.equal(field().Text(), '91')
        field().SetText('9999')
        step('up')
        assert.equal(app.prefs().config.recent[key], 9999)
        field().SetText('1')
        step('down')
        step('down')
        assert.equal(field().Text(), '0')
        assert.equal(app.prefs().config.recent[key], 0)
    }
})
test('Relative time adjustments enforce a one-day minimum', async () => {
    const app = fixture()
    await app.ready
    const page = () => app.render('groups')
    required(page().find((n) => n.key === 'section-4')).onPress()
    const days = () => required(page().find((n) => n.key === 'recent-relativeDays')).editor
    assert.equal(days().Text(), '30')
    days().SetText('17')
    assert.equal(app.prefs().config.recent.relativeDays, 17)
    for (const [dir, value] of [
        ['up', 18],
        ['down', 17],
    ]) {
        required(page().find((n) => n.key === 'recent-relativeDays-' + dir)).onPress()
        assert.equal(app.prefs().config.recent.relativeDays, value)
        assert.equal(days().Text(), String(value))
    }
    for (const invalid of ['0', '10000', '-5', '1.2']) {
        days().SetText(invalid)
        assert.equal(days().Text(), '17')
        assert.equal(app.prefs().config.recent.relativeDays, 17)
    }
})
test('Status headers expose relevant settings and Unread deduplicates pending and failed sessions', async () => {
    const a = fixture({
        seed: { flags: { 'local:a': { unread: true } } },
        beforeInit: (s) => {
            s.Sessions.List = () => [
                { id: 'a', serverId: 'local', status: 'waiting-question' },
                { id: 'b', serverId: 'local', status: 'error' },
            ]
        },
    })
    await a.ready
    for (const id of ['a', 'b']) assert.equal(a.render().filter((n) => n.key === 'unread-local:' + id).length, 1)
    const page = () => a.render('groups')
    for (const [i, key, keys] of [
        [1, 'running', ['running', 'projects']],
        [2, 'unread', ['unread', 'pending', 'error', 'input', 'projects']],
    ]) {
        required(page().find((n) => n.key === 'section-' + i)).onPress()
        const prefix = 'grip-' + key + '-headerSummary-'
        assert.deepEqual(
            page()
                .filter((n) => n.key?.startsWith(prefix) && !n.key.slice(prefix.length).includes('-'))
                .map((n) => n.key.slice(prefix.length)),
            keys,
        )
        assert.ok(!page().some((n) => n.text === '分组标题 · ' + (i === 1 ? '错误' : '运行中')))
        required(page().find((n) => n.key === 'section-' + i)).onPress()
    }
})
test('Empty projects start hidden, update counts and previews when enabled and support undo after reset', async () => {
    const a = fixture({
        beforeInit: (s) => {
            const request = s.Server.RequestAsync
            s.Server.RequestAsync = async (m: string, url: string) =>
                url === '/api/project'
                    ? {
                          ok: true,
                          json: [
                              { id: 'p', canonical: 'D:/demo' },
                              { id: 'q', canonical: 'D:/empty' },
                          ],
                      }
                    : request(m, url)
        },
    })
    await a.ready
    const page = () => a.render('groups')
    required(page().find((n) => n.key === 'section-3')).onPress()
    const toggle = () => page().find((n) => n.label === '显示没有会话的项目')
    function check(show: boolean) {
        const nodes = a.render()
        assert.equal(
            nodes.some((n) => n.key === 'local:project:q'),
            show,
        )
        assert.equal(required(toggle()).checked, show)
        assert.equal(
            page().some((n) => n.text === 'empty · 0 / 0'),
            show,
        )
        assert.ok(
            required(nodes.find((n) => n.key === 'projects')).children.some(
                (n) => n?.key === 'inline-summary' && JSON.stringify(n).includes((show ? '2' : '1') + ' 项目'),
            ),
        )
    }
    check(false)
    required(toggle()).onChange({ checked: true })
    check(true)
    required(page().find((n) => n.text === '恢复默认')).onPress()
    check(false)
    required(page().find((n) => n.text === '撤销')).onPress()
    check(true)
})
test('All five summaries support icons, counts, labels and colors', async () => {
    const a = fixture()
    await a.ready
    const page = () => a.render('groups')
    const get = (key: string) => page().find((n) => n.key === key)
    for (const [i, key] of ['running', 'unread', 'projects', 'recent', 'chats'].entries()) {
        const section = 'section-' + (i + 1)
        required(get(section)).onPress()
        for (const field of key === 'projects' ? ['headerSummary', 'projectSummary'] : ['headerSummary']) {
            const prefix = key + '-' + field + '-'
            const order = page()
                .filter((n) => n.key?.startsWith('grip-' + prefix))
                .map((n) => n.key.slice(5 + prefix.length))
                .filter((k) => !k.includes('-'))
            assert.ok(order.length)
            for (const k of order) {
                assert.ok(get('color-' + prefix + k), prefix + k)
                assert.ok(get('grip-' + prefix + k + '-number'))
                assert.ok(get('grip-' + prefix + k + '-text'))
                assert.ok(get('grip-' + prefix + k + '-dot'))
            }
        }
        if (key === 'projects') {
            required(get('grip-projects-headerSummary-projects-text')).children[0].children[1].onChange({
                checked: false,
            })
            required(get('color-projects-headerSummary-projects')).onPress()
            required(a.dialog().find((n) => n.key === 'picker-hex')).editor.SetText('#123456')
            required(a.dialog().find((n) => n.key === 'picker-save')).onPress()
            const stats = required(
                required(a.render().find((n) => n.key === 'projects')).children.find(
                    (n) => n?.key === 'inline-summary',
                ),
            )
            assert.ok(stats.children.some((n) => n.children?.some((x) => x.text === '1' && x.color === '#737984')))
            assert.ok(stats.children.some((n) => n.children[0].shapes?.[0].stroke === '#123456'))
            required(get('grip-projects-headerSummary-projects-dot')).children[0].children[1].onChange({ checked: false })
            assert.deepEqual(a.prefs().config.projects.headerSummaryParts.projects, ['number'])
            assert.ok(a.prefs().config.projects.projectSummaryParts.sessions.includes('dot'))
        }
        required(get(section)).onPress()
    }
})
test('Reordering enabled project parts preserves hidden choices and their positions when restored', async () => {
    const app = fixture()
    await app.ready
    const control = (key: string) => required(app.render('groups').find((node) => node.key === key))
    control('section-3').onPress()
    const grip = (part: string) => control('grip-projects-projectSummary-unread-' + part)
    const setText = (checked: boolean) => grip('text').children[0].children[1].onChange({ checked })
    setText(false)
    grip('number').onDrag({ phase: 'up', dx: -75, width: 65 })
    assert.deepEqual(app.prefs().config.projects.projectSummaryParts.unread, ['number', 'dot'])
    setText(true)
    assert.deepEqual(app.prefs().config.projects.projectSummaryParts.unread, ['number', 'dot', 'text'])
    assert.deepEqual(app.prefs().config.projects.headerSummaryParts.unread, ['dot', 'number', 'text'])
})
test('Hiding pending parts on project rows leaves group headers unchanged', async () => {
    const app = fixture()
    await app.ready
    const page = () => app.render('groups')
    required(page().find((n) => n.key === 'section-3')).onPress()
    for (const k of ['text', 'number', 'dot']) {
        const grip = required(page().find((x) => x.key === 'grip-projects-projectSummary-pending-' + k))
        grip.children[0].children[1].onChange({ checked: false })
    }
    assert.deepEqual(app.prefs().config.projects.projectSummaryParts.pending, [])
    assert.deepEqual(app.prefs().config.projects.headerSummaryParts.pending, ['dot', 'number', 'text'])
    const row = app.render().find((n) => n.key === 'local:project:p')
    assert.ok(!JSON.stringify(row).includes('待处理'))
})
test('Unread follows summary order, hides independently and restores alongside native list controls', async () => {
    const app = fixture()
    await app.ready
    const page = () => app.render('groups')
    const native = () => page().find((x) => x.key === 'hide-native')
    assert.equal(required(native()).checked, true)
    required(native()).onChange({ checked: false })
    assert.equal(app.prefs().hideNativeSessions, false)
    required(page().find((x) => x.key === 'section-3')).onPress()
    const reset = () => page().find((x) => x.text === '恢复默认')
    assert.ok(required(reset()).disabled)
    assert.ok(!page().some((x) => x.text === '显示 0'))
    const grip = () => page().find((x) => x.key === 'grip-projects-headerSummary-unread')
    required(grip()).onDrag({ phase: 'up', dx: -85 })
    assert.equal(app.prefs().config.projects.headerSummary[0], 'unread')
    required(grip()).children[0].children[1].onChange({ checked: false })
    assert.equal(app.prefs().config.projects.headerSummaryShown.unread, false)
    assert.equal(app.prefs().config.projects.projectSummaryShown.unread, true)
    assert.equal(required(reset()).disabled, false)
    required(reset()).onPress()
    assert.equal(app.prefs().config.projects.headerSummaryShown.unread, true)
    assert.equal(app.prefs().config.projects.headerSummary[1], 'unread')
})
test('Resetting a manually reordered group returns to the first page', async () => {
    const app = fixture({
        seed: { orders: { 'local:chats': ['local:b'] } },
        beforeInit(s) {
            s.Sessions.List = () =>
                Array.from({ length: 6 }, (_, i) => ({
                    serverId: 'local',
                    id: 'busy' + i,
                    busy: true,
                    updated: i + 1,
                }))
        },
    })
    await app.ready
    required(
        app
            .render()
            .filter((x) => x.label === '更多')
            .at(-1),
    ).onPress()
    assert.ok(app.render().some((x) => x.text === '已全部显示（7 条）'))
    required(app.render('groups').find((x) => x.key === 'section-5')).onPress()
    required(app.render('groups').find((x) => x.text === '恢复默认')).onPress()
    assert.ok(app.render().some((x) => x.text === '已显示 5 / 7 条'))
})
test('More precedes Less and Show All still allows incremental collapse', async () => {
    const a = fixture({
        beforeInit(s) {
            const read = s.Server.RequestAsync
            s.Server.RequestAsync = async (m: string, p: string, ...args: unknown[]) =>
                p.startsWith('/api/session?')
                    ? {
                          ok: true,
                          json: {
                              data: Array.from({ length: 13 }, (_, i) => ({
                                  id: String(i),
                                  title: '会话 ' + i,
                                  time: { updated: i },
                              })),
                          },
                      }
                    : read(m, p, ...args)
        },
    })
    await a.ready
    const press = (label: string) => required(a.render().find((x) => x.label === label)).onPress()
    const has = (text: string) => a.render().some((x) => x.text === text)
    const hasLess = () => a.render().some((x) => x.label === '更少')
    assert.ok(has('已显示 5 / 13 条'))
    assert.equal(hasLess(), false, '第一页不显示更少')
    press('更多')
    assert.ok(has('已显示 10 / 13 条'))
    assert.equal(hasLess(), true)
    press('更少')
    assert.ok(has('已显示 5 / 13 条'))
    assert.equal(hasLess(), false)
    press('更多')
    press('更多')
    assert.ok(has('已全部显示（13 条）'))
    assert.equal(hasLess(), true)
    assert.ok(a.render().some((x) => x.label === '回到首屏'))
    press('更少')
    assert.ok(has('已显示 8 / 13 条'))
    press('更少')
    assert.ok(has('已显示 5 / 13 条'))
    assert.equal(hasLess(), false)
    press('全部')
    assert.ok(has('已全部显示（13 条）'))
    press('更少')
    assert.ok(has('已显示 8 / 13 条'))
    press('全部')
    press('回到首屏')
    assert.ok(has('已显示 5 / 13 条'))
    assert.equal(hasLess(), false)
})
test('Standalone drafts appear immediately in Chats and disappear when their tabs close', async () => {
    let tabs: object[] = []
    const a = fixture({
        beforeInit: (s) => {
            const read = s.Server.RequestAsync
            s.Server.RequestAsync = async (m: string, p: string, b: unknown, o: unknown) =>
                p === '/api/experimental/location/scratch'
                    ? { ok: true, json: { directory: 'D:/scratch' } }
                    : read(m, p, b, o)
            s.Tabs.List = () => tabs
            s.Tabs.Focus = (id: string) => {
                s.Tabs.focused = id
            }
            s.Tabs.Open = (spec: object) => {
                a.opened.push(spec)
                tabs = [{ id: 'draft-1', server: 'local', kind: 'draft' }]
                return 'draft-1'
            }
        },
    })
    await a.ready
    required(required(a.render().find((x) => x.key === 'chats')).children.find((x) => x?.text === '＋')).onPress()
    await a.flush()
    assert.deepEqual(a.opened.at(-1), { server: 'local', directory: 'D:/scratch' })
    const draft = a.render().find((x) => x.key === 'chats-draft-draft-1')
    assert.ok(draft)
    draft.onPress()
    assert.equal(a.services.Tabs.focused, 'draft-1')
    tabs = []
    assert.ok(!a.render().some((x) => x.key === 'chats-draft-draft-1'))
})
test('Only the newly sent draft enters the front of manual project and Recent orders', async () => {
    const a = fixture({
        seed: {
            config: { recent: { maxRows: 1 } },
            orders: { 'local:local:project:p': ['local:a'], 'local:recent': ['local:a'] },
        },
    })
    await a.ready
    const { Tabs, Sessions } = a.services
    required(
        required(a.render().find((x) => x.key === 'local:project:p')).children.find((x) => x?.text === '＋'),
    ).onPress()
    Sessions.Routed = () => ({ id: 'c', serverId: 'local', projectId: 'p' })
    Sessions.List = () => [Sessions.Routed()]
    Tabs.List = () => [{ id: 't', server: 'local', sessionId: 'c' }]
    Sessions.RoutedChanged.Fire(Sessions.Routed())
    assert.deepEqual(a.prefs().orders['local:recent'], ['local:c', 'local:a'])
    assert.deepEqual(a.prefs().orders['local:local:project:p'], ['local:c', 'local:a'])
    assert.ok(a.render().some((x) => x.key === 'recent-local:c'))
    assert.ok(!a.render().some((x) => x.key === 'recent-local:a'))
})
test('Icon settings show type and color, discard edits on Escape and apply only on save', async () => {
    const a = fixture()
    await a.ready
    const page = () => a.render('groups')
    required(page().find((x) => x.kind === 'tabs')).onChange({ value: 'icons' })
    const edit = () => required(page().find((x) => x.text === '编辑图标')).onPress()
    assert.ok(page().some((x) => /首字母.*#[0-9a-f]{6}/i.test(x.text)))
    const badge = () => required(page().find((x) => x.w === 18 && x.h === 18 && x.radius === 5 && x.fill))
    assert.ok(['#29b765', '#f47c30', '#3059df', '#edb536', '#08a4be', '#7344e0', '#e6469c'].includes(String(badge().fill)))
    assert.equal(badge().children[0].color, '#ffffff')
    assert.equal(badge().children[0].size, 12)
    edit()
    required(a.dialog().find((x) => x.kind === 'field')).editor.SetText('#abcdef')
    a.dismiss()
    edit()
    const hex = required(a.dialog().find((x) => x.kind === 'field')).editor
    assert.notEqual(hex.Text(), 'abcdef')
    hex.SetText('abcdef')
    required(a.dialog().find((x) => x.text === '保存')).onPress()
    assert.equal(a.prefs().icons['local:project:p'].color, '#abcdef')
    assert.equal(badge().fill, '#abcdef')
    assert.equal(badge().children[0].color, '#111111')
})
test('Opening a native tab clears manual unread without unpinning', async () => {
    const a = fixture({ seed: { flags: { 'local:a': { unread: true, pin: true, idle: 0 } } } })
    await a.ready
    assert.ok(a.render().some((x) => x.key === 'unread-local:a'))
    a.services.Sessions.Routed = () => ({ id: 'a', serverId: 'local' })
    a.services.Sessions.RoutedChanged.Fire(a.services.Sessions.Routed())
    assert.ok(!a.render().some((x) => x.key === 'unread-local:a'))
    assert.equal(a.prefs().flags['local:a'].pin, true)
})
test('Range previews respect sidebar visibility and manual unread flags', async () => {
    const a = fixture({
        seed: { flags: { 'local:a': { hidden: true, idle: 0 }, 'local:b': { unread: true, idle: 0 } } },
    })
    await a.ready
    for (const i of [2, 3]) required(a.render('groups').find((x) => x.key === 'section-' + i)).onPress()
    const page = a.render('groups')
    assert.ok(page.some((x) => x.text === '暂无项目'))
    required(page.find((n) => n.label === '显示没有会话的项目')).onChange({ checked: true })
    assert.ok(a.render('groups').some((x) => x.text === 'demo · 0 / 0'))
    assert.ok(page.some((x) => x.text === '未读 · 1 / 1'))
})
test('Project summaries reorder, hide and reset independently of Recent', async () => {
    const a = fixture()
    await a.ready
    const page = () => a.render('groups')
    required(page().find((x) => x.key === 'section-3')).onPress()
    required(page().find((x) => x.key === 'grip-projects-headerSummary-error')).onDrag({ phase: 'up', dx: -240 })
    assert.equal(a.prefs().config.projects.headerSummary[0], 'error')
    assert.equal(a.prefs().config.recent.headerSummary[0], 'running')
    required(page().find((x) => x.text === '恢复默认')).onPress()
    assert.equal(a.prefs().config.projects.headerSummary[0], 'running')
    required(page().find((x) => x.text === '撤销')).onPress()
    assert.equal(a.prefs().config.projects.headerSummary[0], 'error')
})
test('Status icons precede titles and use project row or group header order and colors', async () => {
    const a = fixture({
        seed: {
            flags: { 'local:a': { unread: true } },
            config: {
                projects: {
                    projectSummary: ['pending', 'unread', 'running'],
                    projectSummaryDotColors: { pending: '#123456', unread: '#654321', running: '#abcdef' },
                },
                recent: { headerSummaryDotColors: { running: '#456789' } },
            },
        },
        beforeInit(s) {
            s.Sessions.List = () => [
                { id: 'a', serverId: 'local', busy: true, status: 'waiting-permission' },
                { id: 'child', parentId: 'a', serverId: 'local', busy: true, status: 'waiting-permission' },
                { id: 'b', serverId: 'local', status: 'error' },
            ]
        },
    })
    await a.ready
    const flat = (n?: Node): Node[] => (n ? [n, ...(n.children || []).flatMap(flat)] : [])
    const row = (key: string) => flat(a.render().find((n) => n.key === key))
    const icons = (key: string) => row(key).filter((n) => n.key?.startsWith('session-status-'))
    const project = 'local:project:p-local:a'
    const states = icons(project)
    assert.deepEqual(
        states.map((n) => n.help),
        ['待处理', '未读', '运行中'],
    )
    assert.equal(states[0].children[0].shapes[0].stroke, '#123456')
    assert.equal(states[1].children[0].shapes[0].fill, '#654321')
    assert.equal(states[1].children[0].shapes[1].fill, '#654321')
    assert.equal(states[2].children[0].color, '#abcdef')
    const nodes = row(project)
    const ring = nodes.findIndex((n) => n.key === 'session-status-running')
    assert.ok(ring >= 0 && nodes.findIndex((n) => n.text === 'Demo') > ring)
    assert.equal(icons('recent-local:a')[0].children[0].color, '#456789')
    assert.deepEqual(
        icons('unread-local:a').map((n) => n.help),
        ['未读', '待处理'],
    )
    assert.deepEqual(
        icons('chats-local:b').map((n) => n.help),
        ['错误'],
    )
    required(a.render('groups').find((n) => n.key === 'section-3')).onPress()
    const page = a.render('groups')
    assert.ok(page.some((n) => n.key === 'session-status-pending' && n.children[0].shapes[0].stroke === '#123456'))
    assert.ok(!page.some((n) => n.text === '运行小圈' || n.text === '未读标记'))
    const start = page.findIndex((n) => n.text === '会话状态图标')
    assert.ok(start >= 0)
    required(page.slice(start).find((n) => n.kind === 'checkbox' && n.text === '待处理')).onChange({
        checked: false,
    })
    assert.deepEqual(
        icons(project).map((n) => n.help),
        ['未读', '运行中'],
    )
    assert.equal(a.prefs().config.projects.projectSummaryShown.pending, true)
    assert.ok(icons('recent-local:a').some((n) => n.help === '待处理'))
})
test('Running duration stays on the right with a single running icon on the left', async () => {
    const a = fixture({
        beforeInit(s) {
            const read = s.Server.RequestAsync
            s.Server.RequestAsync = (m: string, path: string, ...args: unknown[]) =>
                path.startsWith('/api/session?')
                    ? Promise.resolve({
                          ok: true,
                          json: { data: [{ id: 'a', title: '计时', time: { busy: 35000 } }] },
                      })
                    : read(m, path, ...args)
        },
    })
    await a.ready
    const nodes = a.render()
    const line = required(nodes.find((n) => n.children?.some((x) => x?.text === '计时')))
    assert.deepEqual(
        line.children.filter(Boolean).map((n) => n.text || n.key),
        ['session-status-running', '计时', '01:05'],
    )
})
test('Ordinary sessions reserve no status space and omit legacy read markers', async () => {
    const a = fixture({ seed: { config: { chats: { showRead: true, mark: '✉' } } } })
    await a.ready
    assert.ok(!a.render().some((n) => n.key?.startsWith('session-status-') || n.text === '✉'))
})
test('Whole-word search preserves regular expression start anchors', () => {
    const { search } = load('./core/query')
    assert.equal(
        search({ sessions: [{ title: 'z a' }] }, { text: '^a| ', word: true, regex: true }).rows.length,
        0,
    )
})
test('Quick menus show effective priority order', async () => {
    const a = fixture({ seed: { config: { recent: { priority: ['input', 'unread', 'running'] } } } })
    await a.ready
    let items: MenuItem[] = []
    a.services.Menu = {
        OpenAsync: async (spec: MenuSpec) => {
            items = spec.items
        },
    }
    await required(a.render().find((x) => x.key === 'options-recent')).onPress()
    const priority = required(items.find((x) => x.title === '优先排序'))
    assert.equal(priority.detail, '正在输入 → 未读 → 运行中')
    assert.ok(priority.children.some((x: any) => x.title === '正在输入优先' && x.checked === true))
})
test('Creating a draft expands only its collapsed project', async () => {
    const a = fixture({ seed: { folded: ['local:project:p', 'recent'] } })
    await a.ready
    required(
        required(a.render().find((x) => x.key === 'local:project:p')).children.find((x) => x?.text === '＋'),
    ).onPress()
    assert.deepEqual(a.opened, [{ server: 'local', directory: 'D:/demo' }])
    assert.deepEqual(a.prefs().folded, ['recent'])
})
test('Search results show project ownership and Escape resets match options', async () => {
    const a = fixture()
    await a.ready
    required(a.render().find((x) => x.label === '区分大小写')).onPress()
    const e = required(a.render().find((x) => x.kind === 'field')).editor
    e.SetText('e')
    assert.ok(a.render().some((x) => x.text === 'demo'))
    e.KeyPressed.Fire('Escape')
    e.SetText('chat')
    assert.ok(a.render().some((x) => x.key === 'chats-local:b'))
    assert.ok(a.render().some((x) => x.text === '未关联项目'))
})
test('Project headers count projects and their sessions and allow hiding both totals', async () => {
    const a = fixture({
        beforeInit(s) {
            const read = s.Server.RequestAsync
            s.Server.RequestAsync = async (m: string, p: string, b: unknown, o: unknown) =>
                m === 'GET' && p.startsWith('/api/session?')
                    ? {
                          ok: true,
                          json: {
                              data: [
                                  { id: 'a', projectID: 'p', time: { created: 1, updated: 2 }, title: 'Demo' },
                                  { id: 'b', time: {}, title: 'Chat' },
                                  { id: 'c', projectID: 'p', time: { created: 1, updated: 3 }, title: 'Other' },
                              ],
                          },
                      }
                    : read(m, p, b, o)
        },
    })
    await a.ready
    const text = (x?: Node): string => (x ? [x.text, ...(x.children || []).map(text)].join('') : '')
    const header = () => text(a.render().find((x) => x.key === 'projects'))
    assert.match(header(), /1 项目2 会话/)
    assert.doesNotMatch(header(), /0 待处理|0 错误|0 运行中/)
    const page = () => a.render('groups')
    required(page().find((x) => x.key === 'section-3')).onPress()
    required(page().find((x) => x.kind === 'checkbox' && x.text === '会话')).onChange({ checked: false })
    assert.doesNotMatch(header(), /2 会话/)
    assert.ok(page().some((x) => x.text === '项目行 · 待处理'))
    assert.ok(page().some((x) => x.text === '项目行 · 错误'))
})
test('Widening restores configured running and unread labels and full totals', async () => {
    const parts = { unread: ['dot', 'number', 'text'] }
    const a = fixture({
        seed: {
            flags: { 'local:a': { unread: true } },
            config: {
                projects: { headerSummaryParts: parts, projectSummaryParts: parts },
            },
        },
        beforeInit(s) {
            s.Sessions.List = () => [{ id: 'a', serverId: 'local', projectId: 'p', busy: true }]
        },
    })
    await a.ready
    const texts = (key: string) =>
        required(
            required(a.render().find((n) => n.key === key)).children.find((n) => n?.key === 'inline-summary'),
        ).children.flatMap((n) => n.children?.map((x) => x.text).filter(Boolean) ?? [n.text])
    assert.ok(!texts('projects').includes('1 运行中'))
    a.setBounds('sidebar', { x: 0, y: 0, width: 450, height: 800 })
    a.setBounds('sidebarSections', { x: 11, y: 64, width: 428, height: 160 })
    assert.deepEqual(texts('projects'), ['1 运行中', '1 未读', '1 项目', '1 会话'])
    assert.deepEqual(texts('local:project:p'), ['1 运行中', '1 未读', '1 会话'])
})
test('Unread envelopes sit beside nonzero counts without borders or empty placeholders', async () => {
    const a = fixture({ seed: { flags: { 'local:a': { unread: true, idle: 0 } } } })
    await a.ready
    const nodes = a.render()
    for (const key of ['projects', 'local:project:p', 'recent', 'running']) {
        const row = required(nodes.find((x) => x.key === key))
        assert.equal(row.h, 36)
        const children = row.children.filter(Boolean)
        const i = children.findIndex((x) => x.key === 'inline-summary')
        if (key === 'running') {
            assert.equal(i, -1)
            continue
        }
        assert.ok(i > 0 && children[i - 1].text)
        const summary = children[i]
        assert.ok(!summary.fill && !summary.border && !summary.wrap && !summary.radius)
        const [dot, num] = summary.children[0].children
        assert.equal(dot.shapes[0].fill, '#218732')
        assert.equal(dot.shapes[1].fill, dot.shapes[0].fill)
        assert.equal(dot.w, 14)
        assert.match(num.text, /^1( 未读)?$/)
        assert.equal(num.color, dot.shapes[0].fill)
        const [chat, count] = required(summary.children.at(-1)).children
        assert.equal(chat.shapes[0].fill, '#3067eb')
        assert.equal(chat.shapes[0].fillRule, 'evenodd')
        assert.equal(count.color, '#737984')
        assert.match(count.text, /^1( 会话)?$/)
    }
    required(a.render('groups').find((x) => x.key === 'section-3')).onPress()
    assert.ok(!a.render('groups').some((x) => x.text === '标题汇总已关闭' || x.text === '0 错误'))
})
test('Each group previews its first ten sorted sessions and retains the actual total', async () => {
    const keys = ['running', 'unread', 'projects', 'recent', 'chats']
    const config = Object.fromEntries(keys.map((k) => [k, { maxRows: 100 }]))
    const data = Array.from({ length: 24 }, (_, i) => ({
        id: String(i),
        title: 'Sample ' + i,
        projectID: i < 12 ? 'p' : undefined,
        time: { updated: i + 1, busy: 4, idle: 2, viewed: 1 },
    }))
    const a = fixture({
        seed: { config },
        beforeInit(s) {
            const read = s.Server.RequestAsync
            s.Server.RequestAsync = async (m: string, p: string, ...args: unknown[]) =>
                p.startsWith('/api/session?') ? { ok: true, json: { data } } : read(m, p, ...args)
        },
    })
    await a.ready
    for (let i = 1; i <= 5; i++) {
        const toggle = () => required(a.render('groups').find((n) => n.key === 'section-' + i)).onPress()
        toggle()
        const page = a.render('groups')
        assert.equal(page.filter((n) => n.text?.startsWith('Sample ')).length, 10, keys[i - 1])
        assert.ok(
            page.some((n) => n.text?.endsWith(' · 10 / ' + (i <= 2 ? 24 : 12))),
            keys[i - 1],
        )
        assert.equal(page.filter((n) => n.text === '...').length, 1)
        toggle()
    }
})
test('Project previews share ten slots and append an ellipsis only on overflow', async () => {
    for (const count of [10, 11]) {
        const projects = ['a', 'b', 'c'].map((id) => ({ id, canonical: 'D:/' + id }))
        const data = Array.from({ length: count }, (_, i) => ({
            id: String(i),
            projectID: projects[i % 3].id,
            title: 'Preview ' + i,
            time: { updated: i },
        }))
        const a = fixture({
            beforeInit(s) {
                s.Server.RequestAsync = async (m: string, p: string) => ({
                    ok: true,
                    json: p === '/api/project' ? projects : { data },
                })
            },
        })
        await a.ready
        required(a.render('groups').find((n) => n.key === 'section-3')).onPress()
        const page = a.render('groups')
        assert.equal(page.filter((n) => n.text?.startsWith('Preview ')).length, 10)
        assert.equal(page.filter((n) => n.text === '...').length, count === 10 ? 0 : 1)
    }
})
test('Projects and Recent page independently through Show All, first page and search', async () => {
    const a = fixture({
        beforeInit(s) {
            const read = s.Server.RequestAsync
            s.Server.RequestAsync = async (m: string, p: string, ...args: unknown[]) =>
                p.startsWith('/api/session?')
                    ? {
                          ok: true,
                          json: {
                              data: Array.from({ length: 12 }, (_, i) => ({
                                  id: String(i),
                                  title: 'Title ' + i,
                                  projectID: 'p',
                                  time: { updated: i },
                              })),
                          },
                      }
                    : read(m, p, ...args)
        },
    })
    await a.ready
    const click = (t: string) => required(a.render().find((x) => x.label === t)).onPress()
    const has = (t: string) => a.render().some((x) => x.text === t)
    assert.ok(has('已显示 5 / 12 条'))
    const pagers = (nodes: Node[]) => nodes.filter((x) => x.children?.[0]?.text === '已显示 5 / 12 条')
    const rows = pagers(a.render())
    assert.deepEqual(
        rows.map((r) => r.pl),
        [26, 10],
    )
    const settings = () => a.render('groups')
    required(settings().find((n) => n.key === 'section-3')).onPress()
    const preview = pagers(settings())[0]
    assert.equal(preview.pl, 0)
    for (const r of [...rows, preview]) {
        const [count, more, all] = r.children
        assert.ok(!count.grow && r.h <= 24)
        assert.equal(r.gap, 8)
        assert.deepEqual(
            [count, more.children[0], all.children[0]].map((n) => n.size),
            [11, 11, 11],
        )
        for (const action of [more, all]) assert.equal(action.children[0].color, count.color)
    }
    preview.children[2].onPress()
    assert.equal(settings().filter((n) => n.text?.startsWith('Title ')).length, 10)
    assert.ok(settings().some((n) => n.text === 'demo · 10 / 12'))
    assert.equal(settings().filter((n) => n.text === '...').length, 1)
    const back = required(settings().find((n) => n.label === '回到首屏'))
    assert.equal(back.children[0].color, preview.children[0].color)
    back.onPress()
    assert.ok(!settings().some((n) => n.text === '...'))
    assert.equal(pagers(settings()).length, 1)
    click('更多')
    assert.ok(has('已显示 10 / 12 条') && has('已显示 5 / 12 条'))
    click('全部')
    assert.ok(has('已全部显示（12 条）'))
    click('回到首屏')
    assert.ok(!has('已全部显示（12 条）'))
    required(a.render().find((x) => x.kind === 'field')).editor.SetText('Title')
    assert.ok(!has('更多') && a.render().some((x) => x.key === 'recent-local:0'))
})
test('Navigation help and preview appear on the left', async () => {
    const a = fixture()
    await a.ready
    required(a.render('groups').find((x) => x.kind === 'tabs')).onChange({ value: 'nav' })
    const rows = a.render('groups')
    assert.ok(rows.some((x) => x.text?.includes('左侧')))
    assert.ok(rows.some((x) => x.kind === 'col' && x.align === 'start' && x.children?.some((n) => n?.h === 3)))
})
