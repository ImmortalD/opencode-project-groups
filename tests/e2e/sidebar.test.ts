import { required } from '../helpers/required.ts'

import assert from 'node:assert/strict'
import test from 'node:test'
import { click, replay, type Element, type Event } from '../helpers/desktop.ts'
const run = replay().bind(null, 'sidebar-sections-ends')
// Native badges can share the same text. Limit lookups to the
// subtree owned by the plugin.
const inFooter = (n: Element) => n.path && n.path.includes('plugin-sidebar-sections')
const rect = (nodes: Element[], key: string) => nodes.filter((n) => n.key === key && inFooter(n))[0]?.rect
// Bring each target into the plugin's native scroll viewport before
// sending pointer events.
function scrollEvents(nodes: Element[], keys: string[]) {
    const viewport = required(nodes.find((n) => n.key === 'sidebar-scroll'))
    assert.ok(viewport.rect[3] > 0, '插件滚动区必须有实际高度')
    const [vx, , vw, vh] = viewport.rect
    const mid =
        keys.reduce((s, k) => {
            const r = rect(nodes, k)
            return r ? s + r[1] + r[3] / 2 : s
        }, 0) / keys.length
    if (!mid) return []
    const dy = Math.round(vyOf(viewport) - mid)
    return dy ? [{ t: 0.15, type: 'wheel', x: vx + vw / 2, y: viewport.rect[1] + vh / 2, dy }] : []
}
const vyOf = (viewport: Element) => viewport.rect[1] + viewport.rect[3] / 2
function drag(nodes: Element[], key: string, dy: number) {
    const [x, y, w, h] = rect(nodes, key)
    return ['move', 'down', 'move', 'move', 'move', 'up'].map((type, i) => ({
        type,
        t: 0.2 + i * 0.18,
        x: x + w / 2,
        y: y + h / 2 + (dy * Math.max(0, i - 1)) / 4,
    }))
}
test('Desktop shares project drafts across entry points and restores unsent text on return', () => {
    const scene = replay().bind(null, 'sidebar-manual-grouped')
    const size = '1440x1500'
    const base = scene([], size)
    const resize = drag(base, 'sidebar-resize', -540)
    const split = scene(resize, size)
    const project = '6c756d656e000000'
    const prefix = 'local:project:' + project + '-draft-'
    const draft = (n: Element) => inFooter(n) && n.key?.startsWith(prefix)
    for (const native of [true, false]) {
        const plus = click(split, (n) => native
            ? n.key === 'new' && n.path.includes(project)
            : n.text === '＋' && n.path.includes(project), 1.8)
        const events: Event[] = [...resize, { ...plus, type: 'move', t: 1.55 }, plus]
        const opened = scene(events, size, 2.4)
        const item = required(opened.find(draft))
        assert.equal(opened.filter(draft).length, 1)
        assert.ok(opened.some((n) => n.key === 'sec-tab-' + item.key.slice(prefix.length) &&
            n.path.includes(project)), '两个列表必须指向同一个原生项目标签')
        const text = 'keep unsent text'
        events.push(click(opened, (n) => n.key === 'prompt', 2.6), { t: 2.8, type: 'type', text })
        events.push(click(opened, (n) => n.key?.includes(project + '-local:ses'), 3.3))
        const away = scene(events, size, 4)
        assert.ok(!away.some((n) => n.key === 'draft'))
        assert.ok(away.some((n) => n.key === 'session-status-input' && n.path.includes(prefix)),
            '切换后项目中的草稿仍然有输入状态')
        events.push(click(away, draft, 4.2))
        const back = scene(events, size, 5)
        assert.equal(required(back.find((n) => n.key === 'prompt')).text, text)
        assert.equal(back.filter(draft).length, 1)
        const before = required(back.find(draft))
        const next = required(back.find((n) => n.key?.includes(project + '-local:ses') && n.rect[1] > before.rect[1]))
        events.push(...drag(back, before.key, next.rect[1] - before.rect[1]).map((e) => ({ ...e, t: e.t + 5 })))
        const moved = scene(events, size, 7)
        assert.ok(required(moved.find(draft)).rect[1] > rect(moved, next.key)[1], '草稿可以拖到正式会话后面')
    }
})
test('Desktop supports sidebar search, drag and collapse', () => {
    const base = run()
    const running = base.filter((n) => inFooter(n) && n.path.includes('running-local:'))
    const icon = running.find((n) => n.key === 'session-status-running')
    const sessionTitle = required(running.find((n) => n.text))
    assert.ok(
        icon &&
            icon.rect[0] + icon.rect[2] < sessionTitle.rect[0] &&
            Math.abs(vyOf(icon) - vyOf(sessionTitle)) < 1,
        '状态图标位于会话标题左侧并垂直居中',
    )
    const header = base.filter((n) => inFooter(n) && n.path.includes('projects/'))
    const english = header.some((n) => n.text === 'Projects')
    const copy = (zh: string, en: string) => (english ? en : zh)
    const title = required(header.find((n) => n.text === copy('项目', 'Projects')))
    const summary = header.find((n) => n.text === '2' || n.text === copy('2 运行中', '2 Running'))
    assert.ok(summary && Math.abs(vyOf(summary) - vyOf(title)) < 1, '汇总和标题同一行')
    const start = required(header.find((n) => n.key === 'inline-summary')).rect[0]
    assert.ok(Math.abs(start - title.rect[0] - title.rect[2] - 5) < 1, '汇总区与标题相距 5 px，包括数字前的图标')
    assert.ok(
        header.every((n) => !n.text || Math.abs(vyOf(n) - vyOf(title)) < 1),
        '窄侧栏不换行',
    )
    const wide = run(
        ['move', 'down', 'move', 'move', 'up'].map((type, i) => ({
            type,
            t: 0.5 + i * 0.1,
            x: i < 2 ? 244 : 504,
            y: 340,
        })),
    )
    const wideHeader = wide.filter((n) => inFooter(n) && n.path.includes('projects/'))
    const full = wideHeader.filter((n) => n.path.includes('inline-summary') && n.text)
    assert.ok(
        full.some((n) => n.text === copy('2 运行中', '2 Running')),
        '拖宽后恢复运行中文字',
    )
    assert.ok(
        full.some((n) => n.text.endsWith(copy(' 会话', ' Sessions'))),
        '拖宽后显示会话总数',
    )
    assert.ok(!full.some((n) => n.text === '…'))
    assert.ok(full.every((n) => n.rect[0] + n.rect[2] <= rect(wide, 'options-projects')[0]))
    for (const [size, start] of [
        ['1440x900', base],
        ['1060x650', run([], '1060x650')],
    ] as const) {
        assert.equal(required(start.find((n) => n.key === 'sidebar-list')).rect[3], 0, '隐藏原生项目区 ' + size)
        assert.ok(required(start.find((n) => n.key === 'home')).rect[3] > 0)
        const [vx, vy0, vw, vh0] = rect(start, 'sidebar-scroll')
        const bottom = run([{ type: 'wheel', t: 0.3, x: vx + vw / 2, y: vy0 + vh0 / 2, dy: -5000 }], size)
        const [, vy, , vh] = rect(bottom, 'sidebar-scroll')
        const [, cy, , ch] = rect(bottom, 'chats')
        const [, sy, , sh] = required(bottom.find((n) => n.key === 'sidebar-contents')).rect
        assert.ok(vy + vh <= sy + sh, '滚动区不超出侧栏 ' + size)
        assert.ok(
            (!rect(start, 'chats') || rect(start, 'chats')[1] > vy + vh) && cy >= vy && cy + ch <= vy + vh,
            '滚轮能到达末尾对话分组',
        )
        const dragged = run(drag(start, 'sidebar-thumb', vh0 - rect(start, 'sidebar-thumb')[3]), size)
        assert.ok(rect(dragged, 'chats')[1] + ch <= vy + vh, '拖动滑块到达末尾')
        assert.deepEqual(rect(dragged, 'sidebar-toolbar'), rect(start, 'sidebar-toolbar'))
        assert.ok(rect(dragged, 'sidebar-thumb')[1] > rect(start, 'sidebar-thumb')[1])
    }
    const resized = run(drag(base, 'sidebar-resize', -120))
    const wheel = { type: 'wheel', t: 0.1, x: 80, y: 330, dy: -260 }
    const projectPage = run([wheel])
    const source = required(
        projectPage.find((n) => n.key?.startsWith('local:project:') && n.key.includes('-local:')),
    )
    const target = projectPage.filter((n) => n.key?.startsWith('local:project:') && !n.key.includes('-local:'))[1]
    const menu = run([
        wheel,
        ...['down', 'up'].map((type, i) => ({
            type,
            button: 'secondary',
            t: 0.7 + i * 0.1,
            x: target.rect[0] + 65,
            y: vyOf(target),
        })),
    ])
    for (const text of [copy('文件资源管理器', 'File Explorer'), copy('复制路径', 'Copy path')])
        assert.ok(
            menu.some((n) => n.text === text),
            text,
        )
    assert.deepEqual(rect(menu, source.key), source.rect, '项目右键不折叠列表')
    const cross = drag(projectPage, source.key, vyOf(target) - vyOf(source)).map((e) => ({ ...e, t: e.t + 0.3 }))
    const prompt = run([wheel, ...cross])
    assert.ok(
        prompt.some((n) => n.text === copy('移动会话', 'Move session')),
        '拖到另一个项目时先确认工作目录',
    )
    const startY = vyOf(required(base.find((n) => n.key?.startsWith('running-local:'))))
    const [, scrollTop, , scrollHeight] = rect(base, 'sidebar-scroll')
    const endY = scrollTop + scrollHeight - 6
    const edge = run([
        { type: 'down', t: 0.1, x: 100, y: startY },
        { type: 'move', t: 0.2, x: 100, y: endY },
        { type: 'up', t: 1.7, x: 100, y: endY },
    ])
    assert.ok(rect(edge, 'sidebar-thumb')[1] > rect(base, 'sidebar-thumb')[1], '会话拖到边缘自动滚动')
    assert.equal(rect(resized, 'sidebar-scroll')[3], rect(base, 'sidebar-scroll')[3] - 120)
    assert.ok(required(resized.find((n) => n.key === 'sidebar-list')).rect[3] > 0, '上拖分隔条恢复原生项目区')
    assert.ok(rect(base, 'sidebar-search-icon'), '搜索框前显示放大镜图标')
    assert.ok(!base.some((n) => n.key === 'search-⌄'), '不再显示搜索范围切换按钮')
    const [x, y, w, h] = rect(base, 'sidebar-search')
    const typing = [
        { t: 0.2, type: 'click', x: x + w / 2, y: y + h / 2 },
        { t: 0.4, type: 'type', text: 'fla' },
        { t: 1.1, type: 'type', text: 'ky' },
    ]
    const results = run(typing)
    assert.equal(
        results.filter((n) => inFooter(n) && ['filter-clear', 'search-×'].includes(n.key)).length,
        1,
        '只显示一个清除入口',
    )
    const [cx, cy, cw, ch] = rect(results, 'search-×') || []
    assert.ok(cw > 0 && ch > 0, '搜索后出现清除按钮')
    const reset = run([...typing, { t: 1.23, type: 'click', x: cx + cw / 2, y: cy + ch / 2 }])
    assert.ok(rect(reset, 'running') && !rect(reset, 'search-×'), '点击清除恢复侧栏')
    const matches = results.filter((n) => n.key?.startsWith('recent-local:'))
    const select = click(results, (n) => n.text === '☑' && n.path.includes('/rows/recent/'), 1.7)
    const selecting = [...typing, { ...select, type: 'move', t: 1.4 }, select]
    const batch = run(selecting, undefined, 2.4)
    assert.ok(rect(batch, 'batch-toolbar'))
    assert.equal(rect(batch, 'sidebar-search')[1], y)
    const edit = [...selecting, click(batch, (n) => n.key === 'search-×', 2.6),
        { t: 3, type: 'type', text: 'no-such-session-7829' }]
    // Desktop replays one character at a time. Read the field only
    // after the entire query has arrived.
    const narrowed = run(edit, undefined, 4.5)
    assert.equal(narrowed.find((n) => n.key === 'sidebar-search')?.text, 'no-such-session-7829')
    assert.ok(rect(narrowed, 'batch-toolbar'))
    assert.ok(!narrowed.some((n) => n.key?.startsWith('recent-local:')))
    assert.deepEqual(batch.filter((n) => n.key?.startsWith('recent-local:')).map((n) => n.key),
        matches.map((n) => n.key), '批量模式保留搜索命中范围')
    const restored = run([...selecting, { type: 'key', name: 'Escape', t: 2.6 }], undefined, 3.2)
    assert.ok(!restored.some((n) => n.key === 'batch-toolbar'))
    assert.equal(restored.find((n) => n.key === 'sidebar-search')?.text, 'flaky')
    const bottomResults = run([...typing, { type: 'wheel', t: 1.35, x: 85, y: 325, dy: -2500 }])
    for (const name of ['running', 'projects', 'recent', 'unread', 'chats'])
        assert.ok(rect(results, name) || rect(bottomResults, name), name)
    const query = results.find((n) => n.key === 'sidebar-search')?.text
    console.log('search width', w, 'query', query, 'results', matches.length)
    const pairs = [
        ['running', 'unread'],
        ...['running-local:', 'local:project:'].map((prefix) =>
            base
                .filter(
                    (n) =>
                        n.key?.startsWith(prefix) && !(prefix === 'local:project:' && n.key.includes('-local:')),
                )
                .slice(0, 2)
                .map((n) => n.key),
        ),
    ]
    const [ul, ut, , uh] = rect(base, 'unread'),
        [, rt, , rh] = rect(base, 'running')
    const dragStart = ut + uh * 0.4,
        dragEnd = rt + rh * 0.5
    const midEvents = ['move', 'down', 'move', 'move', 'move'].map((type, i) => ({
        t: 0.15 + i * 0.12,
        type,
        x: ul + 40,
        y: dragStart + (dragEnd - dragStart) * Math.max(0, (i - 1) / 3),
    }))
    const mid = run(midEvents)
    const ghost = mid.find((n) => n.key === 'drag-preview')
    assert.ok(ghost, 'drag preview visible while pointer held')
    assert.ok(
        mid.some((n) => n.key === 'insert-before' || n.key === 'insert-after'),
        'insertion marker visible',
    )
    assert.ok(ghost.rect[1] < rect(base, 'unread')[1] - 20 && ghost.rect[3] === uh, 'preview follows pointer')
    const failures = []
    for (const [a, b] of pairs) {
        const wheel = scrollEvents(base, [a, b])
        const pre = wheel.length ? run(wheel) : base
        const [left, top, , height] = rect(pre, a),
            [, target, , th] = rect(pre, b)
        const start = top + height * 0.4,
            end = target + th * 0.5
        const events = ['move', 'down', 'move', 'move', 'move', 'move', 'up'].map((type, i) => ({
            t: 0.15 + i * 0.12,
            type,
            x: left + 40,
            y: start + (end - start) * Math.min(1, Math.max(0, (i - 1) / 4)),
        }))
        const result = run([...wheel, ...events])
        const first = rect(result, a)?.[1],
            second = rect(result, b)?.[1]
        console.log('drag', first, second)
        if (!(first > second)) failures.push(a)
    }
    const folded = run([{ t: 0.4, type: 'click', x: 50, y: rect(base, 'running')[1] + 18 }])
    console.log('fold', rect(folded, 'unread'))
    assert.ok(rect(folded, 'unread')[1] < rect(base, 'unread')[1])
    assert.deepEqual(failures, [])
    assert.ok(matches.length && query === 'flaky')
    assert.ok(w >= 120)
    const cleared = run([...typing, { t: 1.23, type: 'key', name: 'Escape' }])
    assert.ok(rect(cleared, 'running'), 'Esc restores sidebar')
    assert.ok(
        !base.some((n) => n.text === copy('　　暂无会话', '  No sessions') && inFooter(n)),
        '默认隐藏无会话的项目',
    )
    const [left, top] = rect(base, pairs[1][0])
    const opened = run([{ t: 0.3, type: 'click', x: left + 55, y: top + 12 }])
    assert.ok(opened.some((n) => n.key === 'session-body-' + pairs[1][0].split(':')[1]))
    console.log('clear, empty state, session click OK')
})
