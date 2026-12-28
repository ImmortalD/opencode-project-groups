import { required } from '../helpers/required.ts'
import test from 'node:test'
import assert from 'node:assert/strict'
import { load } from '../helpers/loader.ts'
import { fixture } from '../helpers/fixture.ts'
const { questions } = load('./navigation/navigation')
const { railBounds, sidebarWidth, sidebarHeight, observeLayout, inferSidebarWidth, chooseSidebarModel } =
    load('./navigation/geometry')

const sample = {
    sidebar: { x: 0, y: 0, width: 240, height: 800 },
    sidebarContent: { x: 12, y: 48, width: 216, height: 742 },
    sidebarSections: { x: 12, y: 64, width: 216, height: 200 },
    sessionHeader: { x: 280, y: 40, width: 920, height: 48 },
    timelineViewport: { x: 280, y: 88, width: 920, height: 592 },
    timelineFrame: { x: 280, y: 88, width: 920, height: 592 },
    timelineContent: { x: 380, y: 100, width: 720, height: 580 },
    composer: { x: 300, y: 700, width: 800, height: 48 },
    composerDock: { x: 280, y: 680, width: 920, height: 120 },
}

function overlayFixture(extra: import('../helpers/fixture.ts').Options = {}) {
    return fixture({
        bounds: sample,
        ...extra,
        beforeInit(s) {
            s.Sessions.Routed = () => ({ id: 'a', serverId: 'local' })
            s.Timeline.Turns = () => [{ role: 'user', messageId: 'q1', text: 'hi' }]
            s.Timeline.ActiveMessage = () => 'q1'
            extra.beforeInit?.(s)
        },
    })
}

test('Scrolling, unchanged layout and highlights reuse history until the timeline changes', async () => {
    let reads = 0
    const a = overlayFixture({
        cacheMemo: true,
        // A tick advances every timer. Disable timestamp rows to isolate
        // layout notifications.
        seed: { config: { projects: { line: false }, recent: { line: false } } },
        beforeInit(s) {
            s.Timeline.Turns = () => {
                reads++
                return [{ role: 'user', messageId: 'q1', text: 'hi' }]
            }
        },
    })
    await a.ready
    const rail = () => required(a.render('window.overlay', { width: 1200, height: 800 })
        .find((n) => n.key === 'question-rail'))
    rail()
    await a.tick()
    const before = rail()
    const count = reads
    const list = () => required(a.render().find((n) => n.key === 'sidebar-scroll'))
    list().onScroll({ maxY: 300, y: 30 })
    const scrolled = list()
    assert.equal(rail(), before)
    a.setBounds('sidebar', sample.sidebar)
    await a.tick()
    assert.equal(list(), scrolled)
    a.services.Timeline.ActiveMessageChanged.Fire()
    rail()
    assert.equal(reads, count)
    a.services.Timeline.Changed.Fire()
    await a.tick()
    rail()
    assert.equal(reads, count + 1)
})

test('Navigation subscribes to redraws before returning on non-session routes', async () => {
    let reads = 0
    const app = fixture({
        onSignalVersionRead: () => reads++,
        beforeInit: (s) => {
            s.App.Route = () => ({ kind: 'home' })
            s.Sessions.Routed = () => null
        },
    })
    await app.ready
    const before = reads
    assert.deepEqual(app.render('window.overlay', { width: 1532, height: 640 }), [])
    assert.ok(reads > before)
})

test('The rail follows logical host bounds and BoundsChanged events', async () => {
    const app = overlayFixture()
    await app.ready
    const rail = () =>
        app.render('window.overlay', { width: 1200, height: 800 }).find((n) => n.key === 'question-rail')
    const first = required(rail())
    assert.equal(first.pin.left, 246)
    assert.equal(first.pin.top, 96)
    assert.equal(first.pin.bottom, 130)
    assert.equal(first.w, 72)
    app.setBounds('sidebar', { ...sample.sidebar, width: 252 })
    assert.equal(required(rail()).pin.left, 258)
    app.setBounds('sidebar', sample.sidebar)
    assert.equal(required(rail()).pin.left, 246)
})

test('BoundsChanged invalidates the cached layout snapshot', async () => {
    const app = overlayFixture()
    const read = app.services.Layout.Bounds
    let reads = 0
    app.services.Layout.Bounds = (region: string) => {
        reads++
        return read(region)
    }
    await app.ready
    const rail = () =>
        app.render('window.overlay', { width: 1200, height: 800 }).find((n) => n.key === 'question-rail')
    assert.equal(required(rail()).pin.left, 246)
    const first = reads
    assert.ok(first > 0)
    rail()
    assert.equal(reads, first, '同一布局版本不重复读取宿主边界')
    app.setBounds('sidebar', { ...sample.sidebar, width: 252 })
    assert.equal(required(rail()).pin.left, 258)
    assert.equal(reads, first * 2)
})

test('Timeline bursts trigger one redraw without subscribing to composer focus', async () => {
    let focusConnected = false
    const app = overlayFixture({
        beforeInit: (s) => {
            s.Composer = {
                Active: () => true,
                IsEmpty: () => true,
                TextChanged: { Connect: () => {} },
                FocusChanged: {
                    Connect: () => {
                        focusConnected = true
                    },
                },
            }
        },
    })
    await app.ready
    assert.equal(focusConnected, false)
    const before = app.pendingDelays()
    app.services.Timeline.Changed.Fire()
    app.services.Timeline.Changed.Fire()
    app.services.Timeline.Changed.Fire()
    assert.equal(app.pendingDelays() - before, 1)
})

test('Missing required bounds suppress the rail', async () => {
    const app = overlayFixture()
    await app.ready
    app.clearBounds('timelineContent')
    assert.equal(
        app.render('window.overlay', { width: 1200, height: 800 }).find((n) => n.key === 'question-rail'),
        undefined,
    )
    app.setBounds('timelineContent', sample.timelineContent)
    assert.ok(app.render('window.overlay', { width: 1200, height: 800 }).find((n) => n.key === 'question-rail'))
    app.clearBounds('composerDock')
    assert.equal(
        app.render('window.overlay', { width: 1200, height: 800 }).find((n) => n.key === 'question-rail'),
        undefined,
    )
})

test('Unavailable bounds discard stale rail positions', async () => {
    const app = overlayFixture()
    await app.ready
    const rail = () =>
        app.render('window.overlay', { width: 1200, height: 800 }).find((n) => n.key === 'question-rail')
    assert.equal(required(rail()).pin.left, 246)
    app.clearBounds('sessionHeader')
    assert.equal(rail(), undefined)
    app.setBounds('sessionHeader', sample.sessionHeader)
    assert.equal(required(rail()).pin.left, 246)
    assert.equal(required(rail()).pin.top, 96)
})

test('Switching sessions clears old bounds and hides the previous rail', async () => {
    const app = overlayFixture()
    await app.ready
    const rail = () =>
        app.render('window.overlay', { width: 1200, height: 800 }).find((n) => n.key === 'question-rail')
    assert.ok(rail())
    for (const region of [
        'sessionHeader',
        'timelineViewport',
        'timelineFrame',
        'timelineContent',
        'composer',
        'composerDock',
    ])
        app.clearBounds(region)
    app.services.Sessions.Routed = () => ({ id: 'b', serverId: 'local' })
    app.services.Sessions.RoutedChanged.Fire()
    assert.equal(rail(), undefined)
    app.setBounds('sessionHeader', sample.sessionHeader)
    app.setBounds('timelineViewport', sample.timelineViewport)
    app.setBounds('timelineFrame', sample.timelineFrame)
    app.setBounds('timelineContent', sample.timelineContent)
    app.setBounds('composer', sample.composer)
    app.setBounds('composerDock', sample.composerDock)
    assert.ok(rail())
})

test('Returning to a session restores question count and order', async () => {
    const app = overlayFixture()
    await app.ready
    const { Sessions, Timeline } = app.services
    function switchTo(id: string, messages: string[]) {
        Sessions.Routed = () => ({ id, serverId: 'local' })
        Timeline.Turns = () => messages.map((messageId) => ({ role: 'user', messageId, text: messageId }))
        Timeline.ActiveMessage = () => messages[0]
        Sessions.RoutedChanged.Fire()
        return app.render('window.overlay', { width: 1200, height: 800 })
            .map((node) => node.key)
            .filter((key) => key?.startsWith('question-') && key !== 'question-rail')
    }
    const original = switchTo('a', ['q1', 'q2'])
    assert.deepEqual(original, ['question-q1', 'question-q2'])
    assert.deepEqual(switchTo('b', ['q3']), ['question-q3'])
    assert.deepEqual(switchTo('a', ['q1', 'q2']), original)
})

test('Missing layout APIs use default geometry without launching processes or scripts', async () => {
    assert.equal(
        observeLayout({ svc: () => ({ Narrow: () => false }) }, () => {}),
        null,
    )
    let spawned = 0
    const app = fixture({
        beforeInit: (s) => {
            delete s.Layout.Bounds
            s.Process = {
                Spawn: () => {
                    spawned++
                    throw Error('不应启动进程')
                },
            }
        },
    })
    await app.ready
    assert.deepEqual(app.render('window.overlay', { width: 1200, height: 800 }), [])
    assert.ok(app.render('sidebar.section').some((n) => n.key === 'sidebar-scroll'))
    assert.equal(spawned, 0)
})

test('Logical host bounds determine rail placement and sidebar dimensions', () => {
    assert.equal(railBounds(sample, 1200, 800, 72, 32).left, 272)
    assert.equal(railBounds(sample, 1200, 800, 72, 0).left, 240)
    assert.equal(railBounds(sample, 1200, 800, 72, 64).left, 304)
    assert.equal(sidebarWidth(sample), 240)
    assert.equal(sidebarHeight(sample), 716)
    const missing: Partial<typeof sample> = { ...sample }
    delete missing.sidebarSections
    assert.equal(sidebarHeight(missing), null)
    const noHeader: Partial<typeof sample> = { ...sample }
    delete noHeader.sessionHeader
    assert.equal(railBounds(noHeader, 1200, 800), null)
    const invalid = { ...sample, sidebar: { x: 12, y: 48, width: Number.NaN, height: 742 } }
    assert.equal(railBounds(invalid, 1200, 800), null)
})

test('Legacy navigation infers sidebar width from SideWidth and handles drag buckets', () => {
    assert.equal(inferSidebarWidth(1532, 668, null, true), 240)
    assert.equal(inferSidebarWidth(1532, 540, null, true), 368)
    assert.equal(inferSidebarWidth(1532, 640, 240, false), 240)
    assert.equal(inferSidebarWidth(1532, 640, 240, true), 268)
    assert.equal(inferSidebarWidth(1532, 0, 240, true), null)
})

test('Legacy navigation distinguishes default and resized chat widths', () => {
    const model = chooseSidebarModel(1670.67, 963.33, null)
    assert.equal(model.chatWidth, 400)
    assert.ok(Math.abs(model.width - 283.33) <= 0.5)
    const fresh = chooseSidebarModel(1670.67, 806.67, null)
    assert.equal(fresh.chatWidth, 600)
    assert.ok(Math.abs(fresh.width - 240) <= 0.5)
    assert.ok(Math.abs(chooseSidebarModel(1670.67, 963.33, 400).width - 283.33) <= 0.5)
})

test('Direct sidebar measurements avoid ResizeSide during right-pane drags, pauses and session changes', async () => {
    let raw = 566, id = 'a', resized = 0
    const app = overlayFixture({
        seed: { nav: { distance: 9 } },
        beforeInit(s) {
            delete s.Layout.Bounds
            s.Sessions.Routed = () => ({ id, serverId: 'local' })
            s.Layout.RegionOpen = () => true
            s.Layout.SideWidth = () => raw
            s.Layout.ResizeSide = () => resized++
        },
    })
    await app.ready
    const probe = required(app.render().find(n => n.key === 'sidebar-width'))
    const rail = () => app.render('window.overlay', { width: 1800, height: 900 }).find(n => n.key === 'question-rail')
    assert.equal(rail(), undefined)
    probe.onScroll({ maxX: 1024 - 382.5 })
    for (raw of [566, 640, 736, 736, 807.5, 320, 448, 586.25]) {
        await app.tick()
        assert.equal(required(rail()).pin.left, 413.5)
    }
    id = 'b'
    probe.onScroll({ maxX: 1024 - 452 })
    assert.equal(required(rail()).pin.left, 483)
    assert.equal(resized, 0)
})

test('Legacy navigation probes with ResizeSide and restores the chat pane before settling', async () => {
    const W = 1670.67,
        S = 489.33
    let stored = 600,
        side = 0
    const clamp = (x: number, lo: number, hi: number) => Math.max(lo, Math.min(x, hi))
    const recompute = () => {
        const avail = Math.max(0, W - S - 24)
        side = avail - clamp(stored, 400, Math.max(400, avail - 320))
    }
    recompute()
    const app = overlayFixture({
        beforeInit: (s) => {
            delete s.Layout.Bounds
            s.Layout.SideWidth = () => side
            s.Layout.ResizeSide = (w: number) => {
                const avail = Math.max(0, W - S - 24)
                stored = clamp(avail - w, 400, Math.max(400, avail - 320))
                recompute()
            }
        },
    })
    await app.ready
    const rail = () =>
        app.render('window.overlay', { width: W, height: 1268 }).find((n) => n.key === 'question-rail')
    await app.tick() // No sidebar slot measurement; enable the legacy fallback.
    rail()
    await app.tick()
    rail()
    await app.tick()
    const final = required(rail())
    assert.equal(final.pin.left, 503)
    await app.tick()
    assert.equal(app.prefs().layoutSidebarLayout, undefined)
    assert.ok(Math.abs(stored - 600) < 0.01)
})

test('Session switches recompute chat width so stale window data cannot push the rail into text', async () => {
    let side = 509.3,
        id = 'a'
    const app = overlayFixture({
        seed: { layoutSidebarLayout: { width: 634.7, chatWidth: 400, resized: true }, nav: { distance: 0 } },
        beforeInit: (s) => {
            delete s.Layout.Bounds
            s.Sessions.Routed = () => ({ id, serverId: 'local' })
            s.Layout.SideWidth = () => side
            s.Layout.ResizeSide = (w: number) => {
                side = Math.min(840, w)
            }
        },
    })
    await app.ready
    const rail = () =>
        app.render('window.overlay', { width: 1568, height: 1064 }).find((n) => n.key === 'question-rail')
    await app.tick()
    for (const raw of [509.3, 632]) {
        side = raw
        if (id === 'a') assert.equal(rail(), undefined)
        else assert.equal(required(rail()).pin.left, 312)
        await app.tick()
        rail()
        await app.tick()
        assert.equal(required(rail()).pin.left, 312)
        assert.equal(side, raw)
        id = 'b'
    }
})

test('Without Layout.Bounds the rail tracks changes to SideWidth', async () => {
    let side = 668
    const app = overlayFixture({
        beforeInit: (s) => {
            delete s.Layout.Bounds
            s.Layout.SideWidth = () => side
        },
    })
    await app.ready
    const rail = () =>
        app.render('window.overlay', { width: 1532, height: 600 }).find((n) => n.key === 'question-rail')
    assert.equal(required(rail()).pin.left, 254)
    side = 540
    assert.equal(required(rail()).pin.left, 382)
    assert.ok(app.slots['window.right'])
})

test('Without Layout.Bounds navigation falls back to window dimensions', async () => {
    const app = overlayFixture({
        beforeInit: (s) => {
            delete s.Layout.Bounds
        },
    })
    await app.ready
    const rail = app.render('window.overlay', { width: 1532, height: 600 }).find((n) => n.key === 'question-rail')
    assert.ok(rail)
    assert.equal(rail.pin.left, 254)
    assert.equal(rail.pin.top, 94)
    assert.equal(rail.pin.bottom, 150)
    assert.equal(
        app.render('window.overlay', { width: 1200, height: 600 }).find((n) => n.key === 'question-rail'),
        undefined,
    )
})

test('Configurable logical spacing positions the rail clear of message text', () => {
    assert.equal(railBounds(sample, 1200, 800, 72, 32).left, 272)
    assert.equal(railBounds(sample, 1200, 800, 72, 0).left, 240)
    assert.equal(railBounds(sample, 1200, 800, 72, 68).left, 308)
    assert.equal(railBounds(sample, 1200, 800, 120, 500), null)
    const tight = { ...sample, sidebar: { x: 280, y: 48, width: 216, height: 742 } }
    assert.equal(railBounds(tight, 1200, 800, 72, 32), null)
})

test('Saving a pixel offset updates rail position and the settings preview', async () => {
    const notes: string[] = []
    const a = overlayFixture({
        beforeInit(s) {
            s.Toast.Show = (args: { title: string }) => notes.push(args.title)
        },
    })
    await a.ready
    const rail = () =>
        a.render('window.overlay', { width: 1200, height: 800 }).find((n) => n.key === 'question-rail')
    assert.equal(required(rail()).pin.left, 246)
    const settings = () => a.render('groups')
    required(settings().find((n) => n.kind === 'tabs')).onChange({ value: 'nav' })
    const field = () => settings().find((n) => n.key === 'nav-distance')
    const previewGap = () => required(settings().find((n) => n.key === 'nav-preview-gap')).w
    const previewValue = () => required(settings().find((n) => n.key === 'nav-preview-distance')).text
    assert.equal(required(field()).kind, 'field')
    assert.equal(required(field()).editor.Text(), '6')
    assert.ok(settings().some((n) => n.text === '会话框'))
    assert.equal(previewGap(), 3)
    assert.equal(previewValue(), '6 px')
    const step = (key: string) => required(settings().find((n) => n.key === 'nav-distance-' + key)).onPress()
    step('up')
    assert.equal(required(field()).editor.Text(), '7')
    step('down')
    assert.equal(required(field()).editor.Text(), '6')
    required(field()).editor.SetText('64')
    assert.equal(a.prefs().nav.distance, 64)
    assert.equal(required(field()).editor.Text(), '64')
    assert.equal(required(rail()).pin.left, 304)
    assert.equal(previewGap(), 32)
    assert.equal(previewValue(), '64 px')
    required(field()).editor.SetText('0')
    step('down')
    assert.equal(a.prefs().nav.distance, -1)
    assert.equal(required(rail()).pin.left, 239)
    required(field()).editor.SetText('-500')
    step('down')
    assert.equal(a.prefs().nav.distance, -500)
    assert.equal(required(rail()).pin.left, 0)
    required(field()).editor.SetText('0')
    assert.equal(a.prefs().nav.distance, 0)
    assert.equal(required(field()).editor.Text(), '0')
    assert.equal(required(rail()).pin.left, 240)
    assert.equal(previewGap(), 0)
    assert.equal(previewValue(), '0 px')
    for (const bad of ['1000', '12.5', 'abc', '-501', '--2', '2-', ' 2']) {
        required(field()).editor.SetText(bad)
        assert.equal(required(field()).editor.Text(), '0')
        assert.equal(a.prefs().nav.distance, 0)
    }
    for (const bad of ['', '-']) {
        required(field()).editor.SetText(bad)
        assert.equal(required(field()).editor.Text(), bad)
        required(field()).onSubmit()
        assert.equal(a.prefs().nav.distance, 0)
        assert.match(required(notes.at(-1)), /0.*999/)
        assert.equal(previewGap(), 0)
        assert.equal(previewValue(), '0 px')
    }
    required(field()).editor.SetText('999')
    step('up')
    assert.equal(a.prefs().nav.distance, 999)
    assert.equal(previewGap(), 500)
    assert.equal(previewValue(), '999 px')
    assert.equal(rail(), undefined)
    required(field()).editor.SetText('32')
    assert.equal(a.prefs().nav.distance, 32)
    assert.equal(required(rail()).pin.left, 272)
    assert.equal(a.prefs().nav.distance, 32)
    assert.equal(previewGap(), 16)
    assert.equal(previewValue(), '32 px')
})

test('The sidebar section mounts a bounded native scroller when measurements are available', async () => {
    const a = fixture({ seed: { hideNativeSessions: false } })
    await a.ready
    assert.ok(a.slots['sidebar.section'], 'slot anchored at sidebar.section')
    const initial = a.render('sidebar.section')
    assert.ok(initial.find((n) => n.key === 'sidebar-scroll'))
    a.setBounds('sidebar', { x: 0, y: 0, width: 240, height: 800 })
    a.setBounds('sidebarContent', { x: 11, y: 48, width: 238, height: 939 })
    a.setBounds('sidebarSections', { x: 11, y: 120, width: 238, height: 100 })
    const nodes = a.render('sidebar.section')
    const scroll = nodes.find((n) => n.key === 'sidebar-scroll')
    assert.ok(scroll, 'sidebar-scroll container rendered')
    assert.equal(scroll.scrollY, true)
    assert.equal(scroll.clip, true)
    assert.equal(scroll.minH, 0)
    assert.equal(
        scroll.h +
            required(nodes.find((n) => n.key === 'sidebar-toolbar')).h +
            required(nodes.find((n) => n.key === 'sidebar-resize')).h,
        Math.round(857 * 0.75),
        '默认使用可用高度的四分之三，包含固定搜索栏及拖动条',
    )
    assert.ok(
        nodes.some((n) => n.key === 'sidebar-content'),
        'inner content preserved',
    )
    a.clearBounds('sidebarSections')
    assert.ok(
        a.render('sidebar.section').some((n) => n.key === 'sidebar-scroll'),
        '缺少边界时回退默认高度',
    )
    a.setBounds('sidebarSections', { x: 11, y: 120, width: 238, height: 100 })
    assert.ok(a.render('sidebar.section').some((n) => n.key === 'sidebar-scroll'))
})

test('Measurements position the rail while groups remain in the section slot', async () => {
    const a = overlayFixture()
    await a.ready
    assert.ok(a.render('sidebar.section').some((n) => n.text === '最近'))
    const rail = () =>
        a.render('window.overlay', { width: 1200, height: 800 }).find((n) => n.key === 'question-rail')
    assert.equal(required(rail()).pin.left, 246)
    assert.equal(required(rail()).pl ?? 0, 0)
    a.setBounds('sidebar', { ...sample.sidebar, width: 300 })
    assert.equal(required(rail()).pin.left, 306)
    a.setBounds('composerDock', { x: 280, y: 660, width: 920, height: 120 })
    assert.equal(required(rail()).pin.bottom, 150)
    a.clearBounds('timelineContent')
    assert.equal(rail(), undefined)
    assert.ok(a.render('sidebar.section').some((n) => n.text === '最近'))
})

test('External sidebar layout changes invalidate cached navigation geometry', async () => {
    const a = overlayFixture({ cacheMemo: true })
    await a.ready
    const first = required(
        a.render('window.overlay', { width: 1200, height: 800 }).find((n) => n.key === 'question-rail'),
    )
    a.setBounds('sidebar', { ...sample.sidebar, width: 300 })
    const second = required(
        a.render('window.overlay', { width: 1200, height: 800 }).find((n) => n.key === 'question-rail'),
    )
    assert.notEqual(second.pin.left, first.pin.left)
    assert.equal(second.pin.left, 306)
})

test('Live sidebar drags follow host rectangles and settle on measured bounds at release', async () => {
    const a = overlayFixture({ cacheMemo: true })
    await a.ready
    const rail = () =>
        a.render('window.overlay', { width: 1200, height: 800 }).find((n) => n.key === 'question-rail')
    const start = required(rail())
    a.setBounds('sidebar', { ...sample.sidebar, width: 272 })
    const moving = required(rail())
    assert.equal(moving.pin.left - start.pin.left, 32)
    a.setBounds('sidebar', sample.sidebar)
    const released = required(rail())
    assert.equal(released.pin.left, start.pin.left)
})

const turns = Array.from({ length: 16 }, (_, i) => [
    { role: 'user', messageId: 'q' + i, text: '问' + i },
    { role: 'assistant', messageId: 'a' + i, text: '答' + i, completed: true },
]).flat()
test('Each of sixteen replies belongs only to its nearest preceding question', () => {
    const rows = questions(turns)
    assert.equal(rows.length, 16)
    assert.equal(rows[1].answer, '答1')
    assert.deepEqual(rows[2].ids, ['q2', 'a2'])
})
test('Rail and panel share previews, numbering, search scope and settings across paged turns', async () => {
    const app = overlayFixture({ cacheMemo: true, beforeInit(s) {
        s.Timeline.Turns = () => turns
        s.Timeline.ActiveMessage = () => 'a4'
    } })
    await app.ready
    const render = () => app.render('window.overlay', { width: 1200, height: 800 })
    const get = (key: string) => required(render().find(n => n.key === key))
    const bar = get('question-q4')
    bar.onContextMenu()
    assert.match(bar.help, /^第 5\/16 问.*\n问4\n答4/)
    assert.equal(get('turn-q4').help, bar.help)
    assert.ok(get('questions-thumb').h > 0)
    get('questions-search').onPress()
    const editor = get('questions-field').editor
    editor.SetText('15')
    assert.equal(get('questions-scroll').count, 1)
    assert.match(get('turn-q14').help, /^第 15\/16 问/)
    editor.SetText('问1')
    assert.equal(get('questions-scroll').count, 7)
    editor.SetText('missing')
    assert.ok(render().some(n => n.text === '没有匹配的提问'))
    editor.KeyPressed.Fire('Escape')
    const settings = () => app.render('groups')
    required(settings().find(n => n.kind === 'tabs')).onChange({ value: 'nav' })
    for (const text of ['显示提问总数', '显示提问序号'])
        required(settings().find(n => n.text === text)).onChange({ checked: false })
    assert.match(get('question-q4').help, /^第 5 问/)
    assert.equal(get('turn-q4').help, get('question-q4').help)
    assert.equal(get('turn-q4').children.length, 1)
    assert.ok(!settings().some(n => n.key === 'color-nav-number'))
})

test('The launcher preference allows manual minimization and restores the previous bounds', async () => {
    const app = overlayFixture({ seed: { nav: { minimized: false } } })
    await app.ready
    const render = () => app.render('window.overlay', { width: 1200, height: 800 })
    const get = (key: string) => required(render().find(n => n.key === key))
    assert.ok(!render().some(n => n.key === 'questions-mini'))
    get('question-q1').onContextMenu()
    get('resize-se').onDrag({ phase: 'down' })
    get('resize-se').onDrag({ phase: 'up', dx: 45, dy: 60 })
    const bounds = get('questions-panel')
    get('questions-minimize').onPress()
    get('questions-mini').onHover({ entered: true })
    const panel = get('questions-panel')
    assert.deepEqual([panel.pin, panel.w, panel.h], [bounds.pin, bounds.w, bounds.h])
    panel.onHover({ entered: false })
    panel.onHover({ entered: true })
    await app.tick()
    get('questions-close').onPress()
    assert.ok(!render().some(n => n.key === 'questions-mini'))
    const settings = () => app.render('groups')
    required(settings().find(n => n.kind === 'tabs')).onChange({ value: 'nav' })
    required(settings().find(n => n.text === '默认显示最小化入口')).onChange({ checked: true })
    assert.ok(get('questions-mini').label.endsWith('1/1'))
})

test('Panel and rail retain the clicked ID through paging and a bottom-clamped viewport', async () => {
    let anchor = 'a98'
    const jumps: string[] = []
    const app = overlayFixture({ cacheMemo: true, beforeInit(s) {
        s.Timeline.ActiveMessage = () => anchor
        s.Timeline.Turns = () => Array.from({ length: 99 }, (_, i) => [
            { role: 'user', messageId: `q${i + 1}`, text: `Question ${i + 1}` },
            { role: 'assistant', messageId: `a${i + 1}`, text: 'Reply' },
        ]).flat()
        s.Timeline.ScrollToMessage = (_: string, id: string) => { jumps.push(id); return true }
    } })
    await app.ready
    const render = () => app.render('window.overlay', { width: 1440, height: 800 })
    const get = (key: string) => required(render().find(n => n.key === key))
    const select = (id: number) => {
        assert.equal(get(`turn-q${id}`).fill, 'surface-selected')
        assert.equal(get(`question-q${id}`).children[0].fill, 'text-strong')
        assert.ok(render().some(n => n.text === `${id}/99`))
    }
    const move = (id: string) => {
        anchor = id
        app.services.Timeline.ActiveMessageChanged.Fire(id)
    }
    get('question-q99').onContextMenu()
    get('questions-pin').onPress()
    select(98)
    get('turn-q99').onPress()
    await app.tick()
    move('a98')
    select(99)
    get('question-q98').onPress()
    get('question-q99').onPress()
    select(99)
    get('turn-q6').onPress()
    for (const id of ['a83', 'a45', 'a15', 'a5']) {
        move(id)
        select(6)
        assert.equal(get('questions-scroll').scrollToIndex, undefined)
    }
    await app.tick()
    select(6)
    move('a9')
    select(9)
    assert.deepEqual(jumps, ['q99', 'q98', 'q99', 'q6'])
})

test('Pinned navigation follows the route and ignores stale actions and cancelled resizes', async () => {
    let id = 'a', jump = ''
    const app = overlayFixture({ seed: { nav: { preview: 'off', numberColor: '#abcdef' } }, beforeInit(s) {
        s.Sessions.Routed = () => ({ id, serverId: 'local' })
        s.Timeline.ScrollToMessage = (session: string) => { jump = session; return true }
        s.Timeline.Turns = () => turns
    } })
    await app.ready
    const render = () => app.render('window.overlay', { width: 1200, height: 800 })
    const get = (key: string) => required(render().find(n => n.key === key))
    get('question-q1').onContextMenu()
    const old = get('turn-q1')
    assert.equal(old.help, undefined)
    assert.equal(old.children[0].fill, '#abcdef')
    assert.equal(old.children[0].children[0].color, '#000000')
    assert.equal(get('turn-q2').children[0].children[0].color, '#abcdef')
    get('questions-pin').onPress()
    old.onPress()
    assert.equal(jump, 'a')
    const before = get('questions-panel')
    for (const edge of ['n','s','e','w','ne','nw','se','sw']) {
        const key = 'resize-' + edge
        get(key).onDrag({ phase: 'down' })
        get(key).onDrag({ phase: 'move', dx: 24, dy: 16 })
        const next = get('questions-panel')
        assert.equal(next.w - before.w, edge.includes('w') ? -24 : edge.includes('e') ? 24 : 0)
        assert.equal(next.h - before.h, edge.includes('n') ? -16 : edge.includes('s') ? 16 : 0)
        get(key).onDrag({ phase: 'up', cancelled: true })
        assert.deepEqual(get('questions-panel').pin, before.pin)
    }
    get('questions-search').onPress()
    get('questions-field').editor.SetText('2')
    id = 'b'
    app.services.Sessions.RoutedChanged.Fire()
    old.onPress()
    assert.equal(jump, 'a')
    assert.equal(get('questions-scroll').count, 16)
    get('questions-pin').onPress()
    get('turn-q1').onPress()
    assert.equal(jump, 'b')
    assert.ok(!render().some(n => n.key === 'questions-panel'))
})
test('Paging and stale hover callbacks verify full server identity', async () => {
    const many = Array.from({ length: 60 }, (_, i) => [
        { role: 'user', messageId: 'q' + i, text: '问' + i },
        { role: 'assistant', messageId: 'a' + i, text: '答' + i, completed: true },
    ]).flat()
    const app = fixture()
    await app.ready
    const { Sessions, Timeline } = app.services
    let server = 'local',
        active = 'a10',
        jump = null
    Sessions.Routed = () => ({ id: 'a', serverId: server })
    Timeline.Turns = () => many
    Timeline.ActiveMessage = () => active
    Timeline.ScrollToMessage = (...args: unknown[]) => {
        jump = args
        return true
    }
    const rail = () => app.render('window.overlay', { width: 1532, height: 364 })
    const old = rail(),
        oldPrev = old.find((n) => n.help === '上一段'),
        oldBar = old.find((n) => n.key === 'question-q12')
    assert.ok(oldPrev && oldBar)
    server = 'remote'
    active = 'a14'
    Sessions.RoutedChanged.Fire()
    oldPrev.onPress()
    assert.equal(jump, null)
    oldBar.onHover({ entered: true })
    assert.ok(Math.abs(required(rail().find((n) => n.key === 'question-q12')).w - 23.8) < 0.01)
})
test('Legacy rails retain position and count when adding attachments, typing or clearing long chats', async () => {
    let empty = true
    const app = overlayFixture({
        beforeInit(s) {
            delete s.Layout.Bounds
            s.Composer = { IsEmpty: () => empty, Text: () => '' }
            s.Timeline.Turns = () => Array.from({ length: 70 }, (_, i) => ({
                role: 'user', messageId: `q${i}`, text: 'hi',
            }))
        },
    })
    await app.ready
    await app.tick()
    function read() {
        const nodes = app.render('window.overlay', { width: 1440, height: 900 })
        return {
            pin: required(nodes.find((n) => n.key === 'question-rail')).pin,
            bars: nodes.filter((n) => n.key?.startsWith('question-q')).map((n) => [n.key, n.h]),
        }
    }
    const before = read()
    assert.equal(before.bars.length, 70)
    empty = false
    assert.deepEqual(read(), before)
    app.services.Composer.Text = () => 'line one\nline two'
    assert.deepEqual(read(), before)
    app.services.Composer.Text = () => ''
    empty = true
    assert.deepEqual(read(), before)
})
test('The rail hides when the header and composer leave no room', async () => {
    const app = fixture()
    await app.ready
    app.services.Sessions.Routed = () => ({ id: 'a', serverId: 'local' })
    app.services.Timeline.Turns = () => turns
    assert.equal(app.render('window.overlay', { width: 800, height: 200 }).length, 0)
})
test('History continues beyond twenty pages and stops on a repeated cursor', async () => {
    const app = fixture()
    await app.ready
    app.services.Sessions.Routed = () => ({ id: 'a', serverId: 'local' })
    let n = 0
    app.services.Server.RequestAsync = async () => {
        if (++n > 21) throw Error('重复游标')
        return {
            ok: true,
            json: { data: [{ type: 'user', id: 'u' + n }], cursor: { next: String(Math.min(n, 20)) } },
        }
    }
    const rail = () => app.render('window.overlay', { width: 1532, height: 640 })
    app.setBounds('composerDock', { x: 280, y: 440, width: 920, height: 120 })
    rail()
    await app.flush()
    assert.equal(rail().filter((x) => x.key?.startsWith('question-u')).length, 21)
    assert.equal(n, 21)
})
test('Paged history includes questions outside the loaded timeline', async () => {
    const app = fixture({
        beforeInit: (s) => {
            s.Server.RequestAsync = async (method: string, path: string) => {
                if (method !== 'GET') return { ok: true }
                if (path.includes('/message')) {
                    if (path.includes('cursor=c1'))
                        return {
                            ok: true,
                            json: {
                                data: [{ id: 'u2', type: 'user', text: '第二问', time: { created: 2 } }],
                                cursor: {},
                            },
                        }
                    return {
                        ok: true,
                        json: {
                            data: [{ id: 'u1', type: 'user', text: '第一问', time: { created: 1 } }],
                            cursor: { next: 'c1' },
                        },
                    }
                }
                return {
                    ok: true,
                    json:
                        path === '/api/project'
                            ? [{ id: 'p', canonical: 'D:/demo' }]
                            : {
                                  data: [
                                      { id: 'a', projectID: 'p', time: { created: 1, updated: 2 }, title: 'Demo' },
                                  ],
                              },
                }
            }
        },
    })
    await app.ready
    const { Sessions, Timeline } = app.services
    Sessions.Routed = () => ({ id: 'a', serverId: 'local' })
    Timeline.Turns = () => [
        { role: 'user', messageId: 'u2', text: '第二问', timestamp: 2 },
        { role: 'assistant', messageId: 'a2', text: '回答二', completed: true },
    ]
    Timeline.ActiveMessage = () => 'a2'
    const rail = () => app.render('window.overlay', { width: 1532, height: 600 })
    assert.ok(rail().some((n) => n.key === 'question-u2'))
    await app.flush()
    const bars = rail().filter((n) => n.key?.startsWith('question-u'))
    assert.deepEqual(
        bars.map((n) => n.key),
        ['question-u1', 'question-u2'],
    )
    assert.ok(bars[1].help.includes('回答二'))
    assert.ok(!bars[0].help.includes('回答二'))
})
test('Session changes invalidate callbacks while current answers map to questions and clicks use native highlighting', async () => {
    const app = fixture()
    await app.ready
    const { Sessions, Timeline } = app.services
    let current = 'a',
        jump
    Sessions.Routed = () => ({ id: current, serverId: 'local' })
    Timeline.Turns = () => turns
    Timeline.ActiveMessage = () => (current === 'a' ? 'a1' : 'a2')
    Timeline.ScrollToMessage = (...args: unknown[]) => {
        jump = args
        return true
    }
    const rail = () => app.render('window.overlay', { width: 1532, height: 600 })
    assert.equal(required(rail().find((n) => n.key === 'question-rail')).pin.left, 266)
    assert.equal(required(rail().find((n) => n.key === 'question-rail')).pin.bottom, 250)
    app.setBounds('sidebar', { ...sample.sidebar, width: 202 })
    assert.equal(required(rail().find((n) => n.key === 'question-rail')).pin.left, 208)
    app.setBounds('composerDock', { x: 280, y: 320, width: 920, height: 120 })
    assert.equal(required(rail().find((n) => n.key === 'question-rail')).pin.bottom, 290)
    app.services.Layout.Narrow = () => true
    assert.equal(
        rail().find((n) => n.key === 'question-rail'),
        undefined,
    )
    app.services.Layout.Narrow = () => false
    const old = required(rail().find((n) => n.key === 'question-q1'))
    assert.ok(old.w > 20)
    old.onPress()
    assert.deepEqual(jump, ['a', 'q1', { highlight: true }])
    current = 'b'
    jump = null
    old.onPress()
    assert.equal(jump, null)
    assert.ok(required(rail().find((n) => n.key === 'question-q2')).w > old.w / 2)
    assert.equal(app.slots['window.overlay'].render({}, { width: 400 }), null)
    app.services.App.Route = () => ({ kind: 'settings' })
    assert.equal(app.slots['window.overlay'].render({}, { width: 800, height: 600 }), null)
})
