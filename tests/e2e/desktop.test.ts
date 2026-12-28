import { required } from '../helpers/required.ts'

import assert from 'node:assert/strict'
import test from 'node:test'
import { click, replay, type Event, type Element } from '../helpers/desktop.ts'
import initial from '../fixtures/settings-click.json' with { type: 'json' }
const run = replay()
test('Desktop previews the minimized list without stealing focus and keeps pinned lists open', () => {
    const initial = run('session')
    const get = (nodes: Element[], key: string) => required(nodes.find(n => n.key === key))
    const mini = get(initial, 'questions-mini')
    assert.equal(mini.rect[3], 26)
    const events: Event[] = [
        click(initial, n => n.key === 'prompt', 0.25),
        { ...click(initial, n => n.key === mini.key), type: 'move' },
    ]
    const expanded = run('session', events, undefined, 1)
    assert.ok(get(expanded, 'prompt').focused)
    assert.deepEqual(get(expanded, 'questions-panel').rect.slice(0, 2), mini.rect.slice(0, 2))
    const leave = { type: 'move', x: 850, y: 600, t: 1.3 }
    const compact = run('session', [...events, leave], undefined, 2)
    assert.deepEqual(get(compact, mini.key).rect, mini.rect)
    assert.ok(!compact.some(n => n.key === 'questions-panel'))
    events.push(click(expanded, n => n.key === 'questions-pin', 1.1), leave)
    const pinned = run('session', events, undefined, 2)
    events.push(click(pinned, n => n.key === 'questions-minimize', 2.2))
    const minimized = run('session', events, undefined, 2.9)
    assert.deepEqual(get(minimized, mini.key).rect, mini.rect)
    assert.ok(!minimized.some(n => n.key === 'questions-panel'))
})

test('Desktop keeps a single stationary rail throughout question panel transitions', () => {
    const scene = 'sidebar-sections-ends'
    const positions = (nodes: Element[]) => nodes
        .filter(n => n.key?.startsWith('question-msg'))
        .map(n => [n.key, ...n.rect.slice(0, 2)])
    const initial = run(scene)
    const expected = positions(initial)
    const bar = click(initial, n => n.key?.startsWith('question-msg'))
    const events: Event[] = ['down', 'up'].map((type, i) => ({
        ...bar, type, button: 'secondary', t: 0.5 + i * 0.1,
    }))
    const opened = run(scene, events, undefined, 1.1)
    events.push(click(opened, n => n.key === 'questions-close', 1.2))
    // A settled screenshot misses both the duplicate bars and the
    // displaced origin during Desktop's enter and exit transitions.
    for (const t of [0.62, 0.73, 1.29, 1.36]) {
        assert.deepEqual(positions(run(scene, events, undefined, t)), expected, `rail at ${t}s`)
    }
    const closed = run(scene, events)
    assert.ok(!closed.some(n => n.key === 'questions-panel'))
    assert.deepEqual(positions(closed), expected)
})

test('Desktop opens a question panel, moves, resizes, filters and jumps while pinned', () => {
    const session = run('session')
    const bar = click(session, n => n.key?.startsWith('question-msg'))
    const events: Event[] = ['down', 'up'].map((type, i) => ({
        ...bar, type, button: 'secondary', t: 0.5 + i * 0.1,
    }))
    const get = (nodes: Element[], key: string) => required(nodes.find(n => n.key === key))
    const panel = run('session', events)
    const [x, y, w, h] = get(panel, 'questions-panel').rect
    const first = required(panel.find(n => n.key?.startsWith('turn-msg')))
    const [, buttonY, buttonWidth, buttonHeight] = get(panel, 'questions-pin').rect
    assert.deepEqual([buttonWidth, buttonHeight], [26, 26])
    assert.equal(buttonY - y, 7)
    assert.equal(first.rect[1] - buttonY - buttonHeight, 2)
    assert.equal(first.rect[3], 30)
    assert.equal(first.label, required(session.find(n => n.key?.startsWith('question-msg'))).label)
    assert.ok(!run('session', [...events, { t: 1, type: 'key', name: 'Escape' }])
        .some(n => n.key === 'questions-panel'))
    function drag(nodes: Element[], key: string, t: number, dx: number, dy: number) {
        const pos = click(nodes, n => n.key === key)
        for (const [i, type] of ['move', 'down', 'move', 'move', 'up'].entries()) {
            const f = [0, 0, 0.5, 1, 1][i]
            events.push({ type, t: t + i * 0.1, x: pos.x + dx * f, y: pos.y + dy * f })
        }
        return run('session', events, undefined, t + 0.7)
    }
    const moved = drag(panel, 'questions-move', 1, 80, 50)
    assert.deepEqual(get(moved, 'questions-panel').rect, [x + 80, y + 50, w, h])
    const resized = drag(moved, 'resize-se', 2, 60, 40)
    assert.deepEqual(get(resized, 'questions-panel').rect, [x + 80, y + 50, w + 60, h + 40])
    const pin = click(resized, n => n.key === 'questions-pin', 3)
    events.push(pin,
        click(resized, n => n.key === 'questions-search', 3.3),
        { type: 'type', text: '1', t: 3.7 })
    const filtered = run('session', events, undefined, 4)
    assert.equal(filtered.filter(n => n.key?.startsWith('turn-msg')).length, 1)
    const prompt = click(filtered, n => n.key === 'prompt')
    const pointer = [
        { ...click(filtered, n => n.key === first.key, 4.1), type: 'move' },
        ...['move', 'down', 'up'].map((type, i) => ({ ...prompt, type, t: 4.2 + i * 0.1 })),
    ]
    for (const pinned of [true, false]) {
        const before = pinned ? events : events.filter(e => e !== pin)
        const focused = run('session', [...before, ...pointer], undefined, 4.55)
        assert.ok(get(focused, 'prompt').focused, `composer focus before typing, pinned=${pinned}`)
        assert.equal(focused.some(n => n.key === 'questions-outside' && n.focused), false)
    }
    const switchFocus = [...events, ...pointer,
        { type: 'type', text: 'abc', t: 4.6 },
    ]
    const searchInput = (nodes: Element[]) =>
        required(nodes.find(n => n.path.includes('questions-field/') && n.key === 'input'))
    const writing = run('session', switchFocus, undefined, 5)
    assert.ok(get(writing, 'prompt').focused)
    assert.equal(get(writing, 'prompt').text, 'abc')
    assert.equal(searchInput(writing).text, '1')
    const searching = run('session', [...switchFocus,
        click(writing, n => n.key === 'questions-field', 5.2),
        { type: 'type', text: '2', t: 5.6 },
    ], undefined, 6)
    assert.ok(searchInput(searching).focused)
    assert.equal(searchInput(searching).text, '12')
    assert.equal(get(searching, 'prompt').text, 'abc')
    events.push(click(filtered, n => n.key === first.key, 4.2))
    const jumped = run('session', events, undefined, 5.5)
    assert.ok(get(jumped, 'questions-panel'))
    assert.ok(required(jumped.find(n => n.key?.startsWith('question-msg'))).rect[2] > 40)
})

function editColor(events: Event[], panel: Element[], time: number) {
    const input = (key: string, value: string, length: number) => {
        events.push(click(panel, (n) => n.key === 'picker-' + key, time += 0.12))
        events.push({ type: 'key', name: 'End', t: time += 0.06 })
        for (let i = 0; i < length; i++) events.push({ type: 'key', name: 'Backspace', t: time += 0.04 })
        for (const text of value) events.push({ type: 'type', text, t: time += 0.06 })
    }
    const fields = (page: Element[]) => ['hex', 'r', 'g', 'b'].map((key) =>
        required(page.find((n) => n.key === 'input' && n.path.includes('picker-' + key + '/'))).text,
    )
    assert.match(fields(panel)[0], /^[a-f0-9]{6}$/i)
    input('hex', '009f90', 6)
    const typed = run('settings', events, undefined, time + 0.1)
    assert.deepEqual(fields(typed), ['009f90', '0', '159', '144'])
    input('r', '255', 1)
    input('g', '0', 3)
    input('b', '32', 3)
    const result = run('settings', events, undefined, time + 1)
    assert.deepEqual(fields(result), ['ff0020', '255', '0', '32'])
    assert.equal(required(result.find((n) => n.key === 'picker-preview')).fill, '#ff0020ff')
}
// Restrict scroll events to the plugin's own viewport.
function scrollIntoView(nodes: Element[], find: (node: Element) => unknown) {
    const viewport = required(nodes.find((n) => n.key === 'sidebar-scroll'))
    const node = nodes.find(find)
    assert.ok(node, String(find))
    assert.ok(viewport.rect[3] > 0)
    const [, , vw, vh] = viewport.rect
    const [, , , h] = node.rect
    const cy = node.rect[1] + h / 2,
        vy = viewport.rect[1] + vh / 2
    if (cy >= viewport.rect[1] + 4 && cy <= viewport.rect[1] + vh - 4) return []
    return [
        {
            t: 0.2,
            type: 'wheel',
            x: viewport.rect[0] + vw / 2,
            y: viewport.rect[1] + vh / 2,
            dy: Math.round(vy - cy),
        },
    ]
}
test('Desktop positions previews correctly throughout navigation and timestamp transitions', () => {
    const settings = run('settings', initial)
    function checkPosition(events: Event[], find: (n: Element) => boolean) {
        // The settled layout looked correct even with the old bug. Sample
        // the transition while controls from the previous page could still
        // overlap the preview.
        const at = required(events.at(-1)).t
        const position = (delay: number) =>
            required(run('settings', events, undefined, at + delay).find(find)).rect.slice(0, 2)
        assert.deepEqual(position(0.1), position(0.6))
    }
    checkPosition([
        ...initial,
        click(settings, (n) => n.key === 'tab-icons', 0.6),
        click(settings, (n) => n.key === 'tab-nav', 1.1),
    ], (n) => n.key === 'nav-preview-distance')
    const open = [
        ...initial,
        click(settings, (n) => n.key === 'section-1', 0.6),
        { t: 0.85, type: 'wheel', x: 800, y: 540, dy: -850 },
    ]
    const toggle = click(run('settings', open), (n) => ['显示时间行', 'Show timestamps'].includes(n.label), 1.5)
    const sample = (n: Element) => ['检查项目配置', 'Check project settings'].includes(n.text)
    checkPosition([...open, toggle], sample)
    checkPosition([...open, toggle, { ...toggle, t: 2.1 }], sample)
})
test('Desktop settings, batch selection and question navigation work together', () => {
    const settings = run('settings', initial)
    const english = settings.some((n) => n.text === 'Add')
    const copy = (zh: string, en: string) => (english ? en : zh)
    {
        const events = [
            ...initial,
            click(settings, (n) => n.key === 'hidden-path'),
            { t: 0.75, type: 'type', text: 'D:/Work/multica' },
            click(settings, (n) => n.text === copy('添加', 'Add'), 2),
        ]
        const added = run('settings', events, undefined, 2.4)
        assert.ok(added.some((n) => n.text === 'D:\\Work\\multica'))
        const removed = run(
            'settings',
            [...events, click(added, (n) => n.text === copy('移除', 'Remove'), 2.5)],
            undefined,
            3,
        )
        assert.ok(!removed.some((n) => n.text === 'D:\\Work\\multica'))
        console.log('hidden directory add and remove OK')
    }
    for (const [tab, id, text, preview] of [
        ['tab-nav', 'nav-distance', '-42', '-42 px'],
        ['section-1', 'running-maxRows', '37', copy('分页预览 · 最多显示 37 条', 'Page preview · Page size: 37')],
    ]) {
        const open: Event[] = [...initial, click(settings, (n) => n.key === tab)]
        if (tab === 'section-1') open.push({ t: 0.85, type: 'wheel', x: 800, y: 540, dy: -600 })
        const page = run('settings', open)
        const typed = run(
            'settings',
            [
                ...open,
                click(page, (n) => n.key === id, 1.2),
                { t: 1.35, type: 'key', name: 'Backspace' },
                ...Array.from(text, (text, i) => ({ t: 1.5 + i * 0.15, type: 'type', text })),
                { t: 1.95, type: 'type', text: 'a中文 .+' },
            ],
            undefined,
            2.2,
        )
        assert.equal(required(typed.find((n) => n.key === 'input' && n.path.includes(id))).text, text)
        assert.ok(
            typed.some((n) => n.text === preview),
            id + ' 点击后应能退格并连续键入 ' + text,
        )
        console.log(id, 'typing OK')
    }
    {
        const open = [
            ...initial,
            click(settings, (n) => n.key === 'section-1'),
            { t: 0.85, type: 'wheel', x: 800, y: 540, dy: -1200 },
        ]
        const page = run('settings', open)
        const days = [
            ...open,
            click(page, (n) => n.key === 'running-relativeDays', 1.2),
            { t: 1.3, type: 'key', name: 'Backspace' },
            { t: 1.4, type: 'key', name: 'Backspace' },
            { t: 1.5, type: 'type', text: '1' },
            { t: 1.55, type: 'type', text: 'e' },
            { t: 1.6, type: 'type', text: '7' },
        ]
        for (const [dir, value] of [
            ['up', '18'],
            ['down', '16'],
        ]) {
            const result = run(
                'settings',
                [...days, click(page, (n) => n.key === 'running-relativeDays-' + dir, 1.8)],
                undefined,
                2.2,
            )
            assert.equal(
                required(result.find((n) => n.key === 'input' && n.path.includes('running-relativeDays'))).text,
                value,
            )
        }
        console.log('relativeDays typing and arrows OK')
    }
    {
        const open = [
            ...initial,
            click(settings, (n) => n.key === 'section-4'),
            { t: 0.85, type: 'wheel', x: 800, y: 540, dy: -850 },
        ]
        const page = run('settings', open)
        for (const id of ['recent-updatedDays', 'recent-createdDays']) {
            const result = run(
                'settings',
                [
                    ...open,
                    click(page, (n) => n.key === id, 1.1),
                    { t: 1.2, type: 'key', name: 'Backspace' },
                    { t: 1.3, type: 'type', text: '9' },
                    { t: 1.4, type: 'type', text: '天' },
                    { t: 1.5, type: 'type', text: '0' },
                    click(page, (n) => n.key === id + '-down', 1.7),
                ],
                undefined,
                2.2,
            )
            assert.equal(required(result.find((n) => n.key === 'input' && n.path.includes(id))).text, '89')
        }
        console.log('updatedDays and createdDays typing and arrows OK')
    }
    for (const key of [
        'section-0',
        'section-1',
        'section-2',
        'section-3',
        'section-4',
        'section-5',
        'tab-icons',
        'tab-nav',
    ]) {
        const page = run('settings', [...initial, click(settings, (n) => n.key === key)])
        assert.ok(
            page.some(
                (n) =>
                    n.text?.startsWith('⌄') ||
                    n.text === copy('显示项目首字母', 'Show project initials') ||
                    n.text === copy('显示会话导航', 'Show session navigation'),
            ),
            key,
        )
        if (key === 'tab-nav') {
            assert.ok(
                page.some((n) => n.key === 'nav-distance'),
                '会话导航页包含距左侧会话框配置',
            )
            const open = [...initial, click(settings, (n) => n.key === key)]
            const stepped = run('settings', [...open, click(page, (n) => n.key === 'nav-distance-up', 1.1)])
            assert.ok(
                stepped.some((n) => n.key === 'nav-preview-distance' && n.text === '7 px'),
                '上调距离立即更新预览',
            )
        }
        if (key === 'section-3') {
            assert.ok(page.some((n) => n.text === copy('分组标题 · 显示顺序', 'Group header · Display order')))
            assert.ok(page.some((n) => n.key === 'move-projects-headerSummary-projects'))
            assert.ok(page.some((n) => n.key === 'move-projects-headerSummary-sessions'))
            for (const part of ['headerSummary-projects', 'projectSummary-sessions', 'projectSummary-unread'])
                assert.ok(page.some((n) => n.key === `move-projects-${part}-dot`), part)
        }
        if (key === 'section-4') {
            const open = [...initial, click(settings, (n) => n.key === key)]
            const close = [...open, click(page, (n) => n.key === key, 1.1)]
            const nextY = (nodes: Element[]) => required(nodes.find((n) => n.key === 'section-5')).rect[1]
            assert.ok(nextY(page) > nextY(settings))
            assert.equal(nextY(run('settings', open, undefined, 0.62)), nextY(page))
            assert.equal(nextY(run('settings', close, undefined, 1.22)), nextY(settings))
        }
        if (key === 'section-2') {
            const open = [
                ...initial,
                click(settings, (n) => n.key === key),
                click(page, (n) => n.key === 'color-unread-headerSummary-unread', 0.8),
            ]
            const panel = run('settings', open)
            const preview = (a: Element[]) => required(a.find((n) => n.key === 'picker-preview')).fill
            assert.equal(preview(panel), '#218732ff')
            const picked = run('settings', [...open, click(panel, (n) => n.key === 'picker-sv', 1.2)])
            assert.notEqual(preview(picked), preview(panel))
            const sample = [...open, click(panel, (n) => n.key === 'picker-dropper', 1.1)]
            const choices = run('settings', sample)
            const sampled = run('settings', [...sample, click(choices, (n) => n.key === 'sample-#34c759', 1.5)], undefined, 2.5)
            assert.equal(preview(sampled), '#34c759ff')
            editColor([...open], panel, 1)
        }
        if (key === 'tab-icons' && page.some((n) => n.text === copy('编辑图标', 'Edit icon'))) {
            const open = [
                ...initial,
                click(settings, (n) => n.key === key),
                click(page, (n) => n.text === copy('编辑图标', 'Edit icon'), 0.75),
                { type: 'wheel', x: 550, y: 610, dy: -420, t: 1 },
            ]
            const dialog = run('settings', open)
            assert.ok(dialog.some((n) => n.text === copy('保存', 'Save')))
            assert.equal(dialog.filter((n) => n.key?.startsWith('swatch-')).length, 100)
            editColor(open, dialog, 1.35)
            console.log('icon dialog OK')
        }
        console.log(key, 'OK')
        if (key === 'section-0') {
            const first = required(page.find((n) => n.key === 'move-settings-order-running')).rect
            const second = required(page.find((n) => n.key === 'move-settings-order-unread')).rect
            const drag = ['move', 'down', 'move', 'move', 'up'].map((type, i) => ({
                type,
                t: 1 + i * 0.1,
                x: first[0] + 15 + (Math.max(0, Math.min(i - 1, 2)) * (second[0] - first[0])) / 2,
                y: first[1] + first[3] / 2,
            }))
            const moved = run('settings', [...initial, click(settings, (n) => n.key === key), ...drag])
            assert.ok(
                required(moved.find((n) => n.key === 'move-settings-order-running')).rect[0] >
                    required(moved.find((n) => n.key === 'move-settings-order-unread')).rect[0],
                'settings drag',
            )
        }
    }
    const sidebar = run('sidebar-sections-ends')
    function checkRail(nodes: Element[]) {
        const [left] = required(nodes.find((n) => n.key?.startsWith('question-msg'))).rect
        const [x] = required(nodes.find((n) => n.key === 'timeline-area')).rect
        assert.equal(left - x, 6, '横杆起点距会话框左边缘 6 px')
    }
    checkRail(sidebar)
    const resize = ['move', 'down', 'move', 'move', 'up'].map((type, i) => ({
        type,
        t: 0.5 + i * 0.1,
        x: [244, 244, 410, 560, 560][i],
        y: 340,
    }))
    const events = [...resize]
    for (const [i, x] of [560, 620, 350].entries()) {
        if (i) {
            const start = required(events.at(-1)).x
            events.push(
                ...resize.map((e, j) => ({ ...e, t: e.t + i * 1.1, x: [start, start, (start + x) / 2, x, x][j] })),
            )
        }
        const dragged = run('sidebar-sections-ends', events, undefined, 1.9 + i * 1.1)
        assert.equal(required(dragged.find((n) => n.key === 'sidebar')).rect[2], x + 4)
        checkRail(dragged)
    }
    console.log('sidebar resize right and left OK')
    // Virtualization mounts only nearby rows. Inspect the headers in
    // successive portions of the list.
    const pages = [
        sidebar,
        ...[950, 5000].map((dy) =>
            run('sidebar-sections-ends', [{ type: 'wheel', t: 0.3, x: 80, y: 300, dy: -dy }]),
        ),
    ]
    for (const name of [
        copy('项目', 'Projects'),
        copy('最近', 'Recent'),
        copy('运行中', 'Running'),
        copy('未读', 'Unread'),
        copy('对话', 'Chats'),
    ])
        assert.ok(
            pages.some((page) => page.some((n) => n.text === name)),
            name,
        )
    const scrollEvents = scrollIntoView(
        sidebar,
        (n) => n.label === copy('项目 · 批量选择', 'Projects · Select multiple'),
    )
    const scrolled = run('sidebar-sections-ends', scrollEvents)
    const batch = click(scrolled, (n) => n.label === copy('项目 · 批量选择', 'Projects · Select multiple'))
    const enterBatch = [...scrollEvents, { ...batch, t: 0.45, type: 'move' }, batch]
    const selection = run('sidebar-sections-ends', enterBatch)
    assert.ok(!selection.some((n) => n.text === copy('退出', 'Exit')))
    const countRect = required(
        selection.find((n) => n.text === copy('项目 · 已选 0 个会话', 'Projects · 0 sessions selected')),
    ).rect
    const bar = required(selection.find((n) => n.key === 'batch-toolbar'))
    assert.equal(bar.focusVisible, false, '鼠标进入批量选择时工具栏无蓝框')
    const listTop = required(selection.find((n) => n.key === 'sidebar-scroll')).rect[1]
    assert.ok(listTop >= countRect[1] + countRect[3] && listTop - countRect[1] <= 20, '计数下方无空行')
    assert.ok(selection.some((n) => n.key === 'sidebar-search'))
    assert.ok(!selection.some((n) => n.text === copy('全选', 'Select all')))
    const selectRow = click(
        selection,
        (n) =>
            n.key?.includes(':project:') &&
            n.key.includes('-local:') &&
            n.rect[1] > required(selection.find((x) => x.key === 'sidebar-scroll')).rect[1],
        2,
    )
    const selected = run('sidebar-sections-ends', [...enterBatch, selectRow], undefined, 2.4)
    assert.ok(selected.some((n) => n.text === copy('项目 · 已选 1 个会话', 'Projects · 1 session selected')))
    const openBatchMenu = [
        ...enterBatch,
        selectRow,
        ...['down', 'up'].map((type, i) => ({
            ...selectRow,
            type,
            t: 2.4 + i * 0.1,
            button: 'secondary',
            y: selectRow.y + 42,
        })),
    ]
    const menu = run('sidebar-sections-ends', openBatchMenu, undefined, 2.9)
    for (const title of [
        copy('项目 · 已选 1 个会话', 'Projects · 1 session selected'),
        copy('全选', 'Select all'),
        copy('标为已读', 'Mark as read'),
        copy('标为未读', 'Mark as unread'),
        copy('归档', 'Archive'),
        copy('删除', 'Delete'),
        copy('退出', 'Exit'),
    ])
        assert.ok(
            menu.some((n) => n.text === title),
            title,
        )
    const viaExit = run(
        'sidebar-sections-ends',
        [...openBatchMenu, click(menu, (n) => n.text === copy('退出', 'Exit'), 3.1)],
        undefined,
        3.7,
    )
    assert.ok(!viaExit.some((n) => n.key === 'batch-toolbar'))
    const allSelected = run(
        'sidebar-sections-ends',
        [...openBatchMenu, click(menu, (n) => n.text === copy('全选', 'Select all'), 3.1)],
        undefined,
        3.7,
    )
    assert.ok(allSelected.some((n) => n.text === copy('项目 · 已选 15 个会话', 'Projects · 15 sessions selected')))
    const dismiss = run(
        'sidebar-sections-ends',
        [...openBatchMenu, { t: 3.1, type: 'key', name: 'Escape' }, { t: 3.5, type: 'key', name: 'Escape' }],
        undefined,
        4,
    )
    assert.ok(!dismiss.some((n) => n.key === 'batch-toolbar'))
    for (const events of [enterBatch, [...enterBatch, selectRow]]) {
        const exited = run(
            'sidebar-sections-ends',
            [...events, { t: 2.4, type: 'key', name: 'Escape' }],
            undefined,
            2.9,
        )
        assert.ok(
            !exited.some((n) => n.key === 'batch-toolbar'),
            'Esc 退出批量模式，事件数 ' + events.length,
        )
    }
    console.log('sidebar, batch OK')
    const session = run('session')
    checkRail(session)
    const first = click(
        session,
        (n) => n.key?.startsWith('question-msg') && n.label?.startsWith(copy('第 1/2 问', 'Question 1/2')),
    )
    const jumped = run('session', [first])
    assert.ok(jumped.some((n) => n.label?.startsWith(copy('第 1/2 问', 'Question 1/2')) && n.rect[2] > 40))
    console.log('timeline OK')
    const review = run('session', [click(session, (n) => n.key === 'side-toggle')])
    assert.ok(required(review.find((n) => n.key === 'timeline-area')).rect[2] < 1200)
    checkRail(review)
    {
        const scene = 'sidebar-sections-ends', size = '1700x950'
        const events = [click(run(scene, [], size), (n) => n.key === 'side-toggle')]
        const divider = (nodes: Element[]) => required(nodes.find((n) => n.key === 'side-resize')).rect[0]
        const left = divider(run(scene, events, size))
        // Pause longer than the debounce interval while still holding the
        // divider, then reverse direction and compare both sides of release.
        const drag = ['move', 'down', 'move', 'move', 'move', 'up'].map((type, i) => ({
            type, t: [1, 1.1, 1.2, 1.9, 2.2, 2.3][i],
            x: left + 4 + [0, 0, 120, -90, -180, -180][i], y: 340,
        }))
        checkRail(run(scene, [...events, ...drag.slice(0, -1)], size, 2.25))
        const released = run(scene, [...events, ...drag], size, 2.45)
        assert.equal(divider(released), left - 180)
        checkRail(released)
        checkRail(run(scene, [...events, ...drag], size, 3.4))
        // Resize the left sidebar while the right pane stays open, then drag
        // the right divider again before the old 350 ms debounce would expire.
        const resizeLeft = ['move', 'down', 'move', 'up'].map((type, i) => ({
            type, t: 3.5 + i * 0.1, x: i < 2 ? 244 : 354, y: 340,
        }))
        const moved = [...events, ...drag, ...resizeLeft]
        const during = run(scene, moved.slice(0, -1), size, 3.78)
        assert.equal(required(during.find(n => n.key === 'timeline-area')).rect[0], 358)
        checkRail(during)
        const start = divider(run(scene, moved, size, 3.97)) + 4
        const again = ['move', 'down', 'move', 'move', 'up'].map((type, i) => ({
            type, t: 4 + i * 0.1, x: start + [0, 0, 80, 177, 177][i], y: 340,
        }))
        checkRail(run(scene, [...moved, ...again.slice(0, -1)], size, 4.37))
        checkRail(run(scene, [...moved, ...again], size, 5))
        const toggle = click(run(scene, [], size), n => n.key === 'sidebar-toggle', 1)
        checkRail(run(scene, [...events, toggle], size, 2))
        checkRail(run(scene, [...events, toggle, { ...toggle, t: 2 }], size, 3))
    }
    {
        const scene = 'sidebar-sections-ends',
            size = '2200x900'
        const events = [click(run(scene, [], size), (n) => n.key === 'side-toggle')]
        let page = run(scene, events, size)
        checkRail(page)
        for (const [i, key] of ['side-resize', 'sidebar'].entries()) {
            const [left, , width] = required(page.find((n) => n.key === key)).rect
            const start = left + width - 4
            events.push(
                ...['move', 'down', 'move', 'move', 'up'].map((type, j) => ({
                    type,
                    t: 1 + i * 1.6 + j * 0.1,
                    x: j < 2 ? start : start + 180,
                    y: 340,
                })),
            )
            page = run(scene, events, size, 2.5 + i * 1.6)
            assert.equal(required(page.find((n) => n.key === 'timeline-area')).rect[0], i ? 428 : 248)
            if (!i)
                assert.equal(
                    required(page.find((n) => n.key === 'side-resize')).rect[0],
                    left + 180,
                    '测量后恢复用户调整的审查区宽度',
                )
            checkRail(page)
        }
        events.push(click(page, (n) => n.key === 'side-toggle', 4.3))
        checkRail(run(scene, events, size, 5.4))
    }
    assert.ok(!run('session', [], '1060x650').some((n) => n.key?.startsWith('question-msg')))
    const positions = (nodes: Element[]) =>
        nodes.filter((n) => n.key?.startsWith('question-msg')).map((n) => [n.key, ...n.rect.slice(0, 2)])
    const initialPositions = positions(session)
    assert.ok(initialPositions.length > 0)
    for (const text of ['x', 'line one\nline two', 'line\n'.repeat(12)]) {
        const typing = run('session', [
            click(session, (n) => n.key === 'prompt'),
            { t: 0.7, type: 'type', text },
        ])
        assert.deepEqual(positions(typing), initialPositions, '输入文字不应导致导航横杆上移')
    }
    console.log('review, resize, composer OK')
})
