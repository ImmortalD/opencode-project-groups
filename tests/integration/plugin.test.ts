import { required } from '../helpers/required.ts'
import test from 'node:test'
import assert from 'node:assert/strict'
import fs from 'node:fs'
import { load } from '../helpers/loader.ts'
import { fixture } from '../helpers/fixture.ts'
test('Sidebar summaries follow logical host bounds and BoundsChanged', async () => {
    const a = fixture({
        beforeInit: (s) => {
            s.Sessions.List = () => [{ id: 'a', serverId: 'local', busy: true, title: 'Demo', projectId: 'p' }]
        },
    })
    await a.ready
    const ripple = 'session-manager:running-ripple'
    assert.ok(a.render().some((n) => n.name === ripple))
    required(a.render('groups').find((n) => n.key === 'section-0')).onPress()
    const animation = () => required(a.render('groups').find((n) => n.key === 'animate-running'))
    assert.equal(animation().checked, true)
    const nodes = a.render()
    const icons = nodes.filter((n) => n.name === ripple)
    assert.ok(icons.length >= 2)
    for (const icon of icons) {
        assert.equal(icon.size, 13)
        assert.equal(icon.spin, undefined)
        assert.equal(icon.color, '#34c759')
        assert.equal(icon.loop, undefined)
    }
    assert.ok(nodes.some((n) => n.key === 'inline-summary'))
    animation().onChange({ checked: false })
    assert.ok(!a.render().some((n) => n.name === ripple || n.spin || n.loop))
    assert.equal(a.render().filter((n) => n.name === 'session-manager:running-static').length, icons.length)
    animation().onChange({ checked: true })
    assert.equal(a.render().filter((n) => n.name === ripple).length, icons.length)
    a.setBounds('sidebar', { x: 0, y: 0, width: 100, height: 800 })
    assert.ok(!a.render().some((n) => n.key === 'inline-summary'))
    a.setBounds('sidebar', { x: 0, y: 0, width: 260, height: 800 })
    assert.ok(a.render().some((n) => n.key === 'inline-summary'))
})
test('R15 keeps the center fixed, expands and fades the ring and omits animation in static mode', () => {
    const read = (name: string) => fs.readFileSync(new URL(`../../gui/icons/running-${name}.svg`, import.meta.url), 'utf8')
    const ripple = read('ripple')
    const still = read('static')
    for (const svg of [ripple, still]) {
        assert.match(svg, /<circle cx="12" cy="12" r="5"\/>/)
        assert.match(svg, /stroke="currentColor"/)
    }
    assert.match(ripple, /attributeName="r" values="4.5;[^"]+;10" dur="1.6s"/)
    assert.match(ripple, /attributeName="opacity" values="[^"]+;0" dur="1.6s"/)
    assert.doesNotMatch(still, /<animate/)
})
test('Default height keeps the sidebar and settings usable without layout bounds', async () => {
    const missing = fixture({
        beforeInit: (s) => {
            delete s.Layout.Bounds
        },
    })
    await missing.ready
    assert.ok(missing.render('sidebar.section').some((n) => n.key === 'sidebar-scroll'))
    assert.ok(missing.render('groups').length > 0)
    const noSections = fixture()
    await noSections.ready
    noSections.clearBounds('sidebarSections')
    assert.ok(noSections.render('sidebar.section').some((n) => n.key === 'sidebar-scroll'))
    assert.ok(noSections.render('groups').length > 0)
})
test('Search expands matching projects temporarily, restores folds and opens results by keyboard', async () => {
    const folded = ['projects', 'recent', 'local:project:p']
    const a = fixture({ seed: { folded } })
    await a.ready
    const get = (key: string) => a.render().find((x) => x.key === key)
    const field = required(get('sidebar-search'))
    field.editor.SetText('Demo')
    for (const key of [
        'running',
        'unread',
        'projects',
        'recent',
        'chats',
        'local:project:p-local:a',
        'recent-local:a',
    ])
        assert.ok(get(key), key)
    assert.ok(!get('chats-local:b'))
    required(get('sidebar-search')).onSubmit()
    assert.equal(a.opened[0].sessionId, 'a')
    required(get('projects')).onPress()
    assert.ok(!get('local:project:p-local:a'))
    field.editor.KeyPressed.Fire('Escape')
    assert.deepEqual(a.prefs().folded, folded)
    assert.ok(!get('recent-local:a'))
    assert.ok(get('chats-local:b'))
})
test('Search displays a static magnifier without a scope selector', async () => {
    const a = fixture()
    await a.ready
    const nodes = a.render()
    const icon = nodes.find((n) => n.key === 'sidebar-search-icon')
    assert.ok(icon, '搜索框前有放大镜图标')
    assert.equal(icon.kind, 'frame')
    assert.equal(icon.role, undefined)
    assert.equal(icon.focusable, undefined)
    assert.equal(icon.onPress, undefined)
    assert.ok(!nodes.some((n) => n.key === 'search-⌄'), '不再显示范围切换按钮')
    const canvas = icon.children?.find((n) => n?.kind === 'canvas')
    assert.ok(canvas, '图标由图形绘制')
    assert.ok(canvas.shapes.some((s) => s.kind === 'circle' && s.stroke === 'text-weak'))
    assert.ok(canvas.shapes.some((s) => s.kind === 'line' && s.color === 'text-weak'))
    required(nodes.find((n) => n.key === 'sidebar-search')).editor.SetText('Demo')
    assert.ok(a.render().some((n) => n.key === 'recent-local:a'))
    assert.match(a.render().find((n) => /^全部会话 · \d+/.test(n.text || ''))?.text || '', /^全部会话 · \d+/)
})
test('Long lists share one scrollbar that reaches the last row and hides when search shortens the list', async () => {
    const a = fixture({
        seed: { config: { chats: { maxRows: 25 } } },
        beforeInit: (s) => {
            const api = s.Server.RequestAsync
            s.Server.RequestAsync = async (...args: unknown[]) =>
                args[1] === '/api/project'
                    ? api(...args)
                    : {
                          ok: true,
                          json: {
                              data: Array.from({ length: 75 }, (_, i) => ({
                                  id: String(i),
                                  time: {},
                                  title: '测试' + i,
                              })),
                          },
                      }
        },
    })
    await a.ready
    const get = (key: string) => a.render().find((x) => x.key === key)
    assert.equal(a.render().filter((n) => n.scrollY).length, 1)
    const thumb = get('sidebar-thumb')
    assert.ok(thumb)
    thumb.onDrag({ phase: 'down', dy: 0 })
    thumb.onDrag({ phase: 'up', dy: 2000 })
    const scroll = required(get('sidebar-scroll'))
    assert.equal(scroll.scrollToIndex, scroll.count - 1)
    required(get('sidebar-search')).editor.SetText('没有结果')
    assert.ok(!get('sidebar-thumb'))
})
test('Hiding the native list fills the sidebar and restoring it recovers the split height without changing tabs', async () => {
    const a = fixture({ seed: { sidebarHeight: 350 } })
    await a.ready
    const height = () => a.render()[0].h
    const toggle = (checked: boolean) =>
        required(a.render('groups').find((n) => n.key === 'hide-native')).onChange({ checked })
    assert.equal(height(), 674)
    toggle(false)
    assert.equal(height(), 350)
    assert.ok(a.render('groups').some((n) => n.text === '保留 OpenCode 原生项目和会话列表。'))
    toggle(true)
    a.setBounds('sidebarContent', { x: 11, y: 48, width: 238, height: 800 })
    assert.equal(height(), 774)
    assert.equal(a.prefs().sidebarHeight, 350)
    assert.deepEqual(a.opened, [])
    assert.deepEqual(a.writes, [])
})
test('Desktop loads the TypeScript entry directly', () => {
    const manifest = fs.readFileSync(new URL('../../gui/plugin.toml', import.meta.url), 'utf8')
    assert.match(manifest, /entry = "init\.ts"/)
})
test('Bottom-edge drags save height only on release and preserve it on cancellation', async () => {
    const a = fixture({ seed: { hideNativeSessions: false } })
    await a.ready
    const get = (key: string) => a.render().find((x) => x.key === key)
    const initial = required(get('sidebar-scroll')).h
    const grip = get('sidebar-resize')
    assert.ok(grip)
    grip.onDrag({ phase: 'down', dy: 0 })
    grip.onDrag({ phase: 'move', dy: 30 })
    assert.equal(required(get('sidebar-scroll')).h, initial + 30)
    assert.equal(a.prefs().sidebarHeight, undefined)
    grip.onDrag({ phase: 'up', dy: 30 })
    const saved = a.prefs().sidebarHeight
    assert.ok(saved > initial)
    grip.onDrag({ phase: 'down', dy: 0 })
    grip.onDrag({ phase: 'up', dy: -60, cancelled: true })
    assert.equal(a.prefs().sidebarHeight, saved)
    assert.equal(required(get('sidebar-scroll')).h, initial + 30)
    const restored = fixture({ seed: a.prefs() })
    await restored.ready
    assert.equal(restored.prefs().hideNativeSessions, false)
    assert.equal(required(restored.render().find((n) => n.key === 'sidebar-scroll')).h, initial + 30)
})
test('Short header drags reorder expanded projects and remove the floating preview on release', async () => {
    const a = fixture()
    await a.ready
    const drag = required(a.render().find((n) => n.key === 'projects')).onDrag
    drag({ phase: 'down', dy: 0 })
    drag({ phase: 'move', dy: 40 })
    assert.equal(a.render().find((n) => n.key === 'drag-preview')?.pin.top, 40)
    drag({ phase: 'up', dy: 40 })
    assert.deepEqual(a.prefs().order.slice(2, 4), ['recent', 'projects'])
    assert.ok(!a.render().some((n) => n.key === 'drag-preview'))
})
test('Upward drags show insertion points, cancellation skips saving and batch mode disables dragging', async () => {
    const a = fixture()
    await a.ready
    const row = (key: string) => a.render().find((x) => x.key === key)
    const drag = required(row('unread')).onDrag
    drag({ phase: 'down', dy: 0 })
    drag({ phase: 'move', dy: -54 })
    assert.ok(required(row('running')).children.some((n) => n?.key === 'insert-before'))
    drag({ phase: 'up', dy: -54, cancelled: true })
    assert.equal(required(a.render().find((n) => n.key === 'running' || n.key === 'unread')).key, 'running')
    drag({ phase: 'down', dy: 0 })
    drag({ phase: 'up', dy: -54 })
    assert.equal(a.prefs().order[0], 'unread')
    required(a.render().find((n) => n.label === '项目 · 批量选择')).onPress()
    assert.equal(required(row('projects')).onDrag, undefined)
    assert.equal(required(row('local:project:p')).onDrag, undefined)
})
test('The native sidebar registers, opens sessions, searches and clears results', async () => {
    const app = fixture()
    await app.ready
    const nodes = app.render()
    assert.ok(app.slots['sidebar.section'])
    required(nodes.find((n) => n.key === 'recent-local:a')).onPress()
    assert.equal(app.opened[0].sessionId, 'a')
    const field = required(nodes.find((n) => n.kind === 'field'))
    field.editor.SetText('Chat')
    assert.ok(!app.render().some((x) => x.text === 'Demo'))
    field.editor.KeyPressed.Fire('Escape')
    assert.ok(app.render().some((n) => n.text === 'Demo'))
})
test('Invalid regex input exposes Clear and clearing restores groups', async () => {
    const app = fixture()
    await app.ready
    const button = (label: string) => app.render().find((n) => n.label === label)
    const clear = () => button('清除搜索条件')
    const editor = required(app.render().find((n) => n.kind === 'field')).editor
    assert.equal(clear(), undefined)
    required(button('正则表达式')).onPress()
    editor.SetText('[')
    assert.ok(clear())
    assert.ok(app.render().some((n) => /正则表达式无效/.test(n.text || '')))
    required(clear()).onPress()
    assert.equal(editor.Text(), '')
    assert.equal(clear(), undefined)
    assert.ok(app.render().some((n) => n.key === 'projects'))
})
test('Plugin prefixes keep slot IDs distinct from other grouping plugins', async () => {
    const app = fixture()
    await app.ready
    assert.equal(app.slots['sidebar.section'].id, 'session-manager-sidebar')
    assert.equal(app.slots['window.overlay'].id, 'session-manager-question-nav')
})
test('Project and group headers toggle on click while the search key stays stable', async () => {
    const app = fixture()
    await app.ready
    const projectHeader = app.render().find((n) => n.key === 'local:project:p')
    assert.ok(projectHeader?.onPress)
    projectHeader.onPress()
    assert.deepEqual(app.prefs().folded, ['local:project:p'])
    assert.ok(!app.render().some((n) => n.key === 'local:project:p-local:a'))
    required(app.render().find((n) => n.key === 'local:project:p')).onPress()
    assert.ok(app.render().some((n) => n.key === 'local:project:p-local:a'))
    const groupHeader = app.render().find((n) => n.key === 'projects')
    assert.ok(groupHeader?.onPress)
    groupHeader.onPress()
    assert.ok(!app.render().some((n) => n.key === 'local:project:p'))
    assert.equal(required(app.render().find((n) => n.kind === 'field')).key, 'sidebar-search')
})
test('Sessions show a grip only during dragging and pins reflect their state through fill', async () => {
    const app = fixture()
    await app.ready
    const row = () => app.render().find((n) => n.onDrag && n.help?.includes('Demo'))
    assert.equal(required(row()).cursor, 'default')
    required(row()).onDrag({ phase: 'down', dy: 0 })
    required(row()).onDrag({ phase: 'move', dy: 6 })
    assert.equal(required(row()).cursor, 'grabbing')
    required(row()).onDrag({ phase: 'up', dy: 6, cancelled: true })
    assert.equal(required(row()).cursor, 'default')
    const pin = required(app.render().find((n) => n.help === '置顶'))
    assert.equal(pin.children[0].kind, 'canvas')
    assert.ok(!pin.children[0].shapes[0].fill)
    pin.onPress()
    assert.ok(required(app.render().find((n) => n.help === '取消置顶')).children[0].shapes[0].fill)
})
test('The sidebar clock schedules on demand and avoids idle one-second redraws', () => {
    const { nextClockDelay } = load('./core/query')
    const now = Date.UTC(2026, 11, 21, 1, 0, 0)
    const cfg = { line: true, created: true, updated: true, format: 0, relativeDays: 30, duration: true }
    assert.equal(nextClockDelay([], [cfg], now), null)
    assert.equal(nextClockDelay([{ created: now - 5000, updated: now - 5000 }], [cfg], now), 1.05)
    assert.equal(nextClockDelay([{ created: now - 5 * 60000, updated: now - 5 * 60000 }], [cfg], now), 60.05)
    assert.equal(
        nextClockDelay([{ created: now - 40 * 86400000, updated: now - 40 * 86400000 }], [cfg], now),
        null,
    )
    assert.equal(
        nextClockDelay([{ created: now - 5000, updated: now - 5000 }], [{ ...cfg, format: 2 }], now),
        null,
    )
    assert.equal(nextClockDelay([{ busy: true, created: now - 40 * 86400000 }], [cfg], now), 1)
    assert.equal(
        nextClockDelay([{ busy: true, created: now - 40 * 86400000 }], [{ ...cfg, duration: false }], now),
        null,
    )
})
test('Missing Layout.Bounds uses default sidebar height without launching processes or scripts', async () => {
    let spawned = 0
    const a = fixture({
        beforeInit: (s) => {
            delete s.Layout.Bounds
            s.App.Platform = 'windows'
            s.Process = {
                Spawn: () => {
                    spawned++
                    throw Error('不应启动进程')
                },
            }
        },
    })
    await a.ready
    assert.ok(a.render().some((n) => n.key === 'sidebar-scroll'))
    assert.equal(spawned, 0)
})
test('Parent window height supports scrolling to the end without layout bounds', async () => {
    const a = fixture({
        seed: { hideNativeSessions: false },
        beforeInit: (s) => {
            delete s.Layout.Bounds
            s.Windows.ParentBounds = () => ({ width: 2506, height: 1843, scale: 1.5 })
        },
    })
    await a.ready
    const get = (key: string) => a.render().find((x) => x.key === key)
    const initial = required(get('sidebar-scroll')).h
    assert.equal(initial, 744)
    const grip = required(get('sidebar-resize'))
    grip.onDrag({ phase: 'down', dy: 0 })
    grip.onDrag({ phase: 'move', dy: 5000 })
    assert.equal(required(get('sidebar-scroll')).h, 935)
    grip.onDrag({ phase: 'up', dy: 5000 })
    assert.equal(a.prefs().sidebarHeight, 979)
    assert.equal(required(get('sidebar-scroll')).h, 935)
})
test('Overlay height supports scrolling to the end without layout bounds', async () => {
    const a = fixture({
        seed: { hideNativeSessions: false },
        beforeInit: (s) => {
            delete s.Layout.Bounds
            s.Windows.ParentBounds = () => ({})
        },
    })
    await a.ready
    assert.equal(required(a.render().find((x) => x.key === 'sidebar-scroll')).h, 361)
    a.render('window.overlay', { width: 1670, height: 1229 })
    await a.tick()
    const get = (key: string) => a.render().find((x) => x.key === key)
    assert.equal(required(get('sidebar-scroll')).h, 744)
    const grip = required(get('sidebar-resize'))
    grip.onDrag({ phase: 'down', dy: 0 })
    grip.onDrag({ phase: 'move', dy: 5000 })
    assert.equal(required(get('sidebar-scroll')).h, 935)
    grip.onDrag({ phase: 'up', dy: 5000 })
    assert.equal(a.prefs().sidebarHeight, 979)
})
test('Settings expose three tabs, six independent sections, group controls and project icon editing', async () => {
    const app = fixture()
    await app.ready
    const render = () => app.render('groups')
    const tabs = required(render().find((n) => n.kind === 'tabs'))
    assert.equal(tabs.items.length, 3)
    assert.equal(render().filter((n) => n.key?.startsWith('section-')).length, 6)
    const headers = render().filter((n) => n.key?.startsWith('section-'))
    assert.ok(headers.every((n) => n.role === 'button' && n.label?.includes('展开')))
    for (let i = 0; i < 6; i++) required(render().find((n) => n.key === 'section-' + i)).onPress()
    assert.equal(
        render().filter((n) => n.key?.startsWith('panel-') && n.enter === 'none' && n.exit === 'none').length,
        6,
    )
    const switches = render().filter((n) => n.kind === 'switch' && n.key?.startsWith('show-'))
    assert.equal(switches.length, 4)
    switches[0].onChange({ checked: false })
    assert.deepEqual(app.prefs().hidden, ['running'])
    assert.equal(required(required(render().find((n) => n.key === 'section-0')).children.at(-1)).text, '⌄')
    assert.ok(render().some((n) => n.text?.includes('调整侧栏排序与显示')))
    const select = required(render().find((n) => n.label === '会话排序'))
    assert.equal(select.options.length, 4)
    select.onChange({ value: '1' })
    assert.equal(app.prefs().config.running.sort, 1)
    assert.equal(app.prefs().config.chats.sort, 4)
    const format = required(render().find((n) => n.kind === 'segmented' && n.label === '时间显示格式'))
    assert.equal(format.value, '0')
    format.onChange({ value: '2' })
    assert.equal(app.prefs().config.running.format, 2)
    assert.equal(app.prefs().config.recent.format, 0)
    tabs.onChange({ value: 'icons' })
    required(render().find((n) => n.text === '编辑图标')).onPress()
    assert.equal(app.dialog().filter((n) => n.key?.startsWith('swatch-')).length, 100)
    required(app.dialog().find((n) => n.text === '取消')).onPress()
    assert.deepEqual(app.prefs().icons, {})
    tabs.onChange({ value: 'nav' })
    const navOptions = render().filter((n) => n.kind === 'segmented')
    assert.equal(navOptions.length, 3)
    navOptions[0].onChange({ value: '22' })
    assert.equal(app.prefs().nav.length, 22)
})
