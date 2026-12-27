import { required } from '../helpers/required.ts'

import assert from 'node:assert/strict'
import test from 'node:test'
import { click, replay, type Event, type Element } from '../helpers/desktop.ts'
import initial from '../fixtures/settings-click.json' with { type: 'json' }
const run = replay()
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
// 只使用插件自身的滚动区。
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
test('Desktop 切换会话导航和显示时间行时，预览在过渡帧即处于最终位置', () => {
    const settings = run('settings', initial)
    function checkPosition(events: Event[], find: (n: Element) => boolean) {
        // 旧版稳定后位置正确，只有点击后的过渡帧会与上一页或已收起的控件重叠。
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
test('Desktop 设置、批量选择与导航', () => {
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
    // 虚拟列表仅挂载可视区附近的行，分段检查标题。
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
    assert.ok(selection.some((n) => n.text === copy('退出', 'Exit')))
    const countRect = required(
        selection.find((n) => n.text === copy('项目 · 已选 0 个会话', 'Projects · 0 sessions selected')),
    ).rect
    const exitRect = required(selection.find((n) => n.text === copy('退出', 'Exit'))).rect
    assert.equal(
        required(selection.find((n) => n.key === 'batch-toolbar')).focused,
        false,
        '整块工具栏不显示焦点框',
    )
    assert.equal(
        required(selection.find((n) => n.key === 'batch-exit')).focusVisible,
        false,
        '鼠标进入批量选择时退出按钮无蓝框',
    )
    assert.ok(exitRect[1] >= countRect[1] + countRect[3], '退出单独占第二行')
    assert.ok(Math.abs(exitRect[0] - countRect[0]) < 1, '退出文字与分组名左对齐')
    assert.ok(exitRect[1] + exitRect[3] <= required(selection.find((n) => n.key === 'sidebar-scroll')).rect[1])
    const viaExit = run(
        'sidebar-sections-ends',
        [...enterBatch, click(selection, (n) => n.text === copy('退出', 'Exit'), 2)],
        undefined,
        2.5,
    )
    assert.ok(viaExit.some((n) => n.key === 'sidebar-search'))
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
    ])
        assert.ok(
            menu.some((n) => n.text === title),
            title,
        )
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
    assert.ok(dismiss.some((n) => n.key === 'sidebar-search'))
    for (const events of [enterBatch, [...enterBatch, selectRow]]) {
        const exited = run(
            'sidebar-sections-ends',
            [...events, { t: 2.4, type: 'key', name: 'Escape' }],
            undefined,
            2.9,
        )
        assert.ok(
            exited.some((n) => n.key === 'sidebar-search'),
            'Esc 退出批量模式，事件数 ' + events.length,
        )
    }
    console.log('sidebar, batch OK')
    const session = run('session')
    checkRail(session)
    const first = click(
        session,
        (n) => n.key?.startsWith('question-msg') && n.label?.startsWith(copy('第 1 问', 'Question 1')),
    )
    const jumped = run('session', [first])
    assert.ok(jumped.some((n) => n.label?.startsWith(copy('第 1 问', 'Question 1')) && n.rect[2] > 40))
    console.log('timeline OK')
    const review = run('session', [click(session, (n) => n.key === 'side-toggle')])
    assert.ok(required(review.find((n) => n.key === 'timeline-area')).rect[2] < 1200)
    checkRail(review)
    {
        const scene = 'sidebar-sections-ends', size = '1700x950'
        const events = [click(run(scene, [], size), (n) => n.key === 'side-toggle')]
        const divider = (nodes: Element[]) => required(nodes.find((n) => n.key === 'side-resize')).rect[0]
        const left = divider(run(scene, events, size))
        // 故意在拖动中停顿超过 350 ms，再反向拖动，检查松手前后的位置。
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
