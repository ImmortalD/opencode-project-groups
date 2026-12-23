import test from 'node:test'
import assert from 'node:assert/strict'
import { load } from '../helpers/loader.ts'
const { normalize, update, reorder, ordered, preferences } = load('./core/preferences')
test('旧配置缺少新字段时保留隐藏目录与手动排序', () => {
    const seed = {
        hiddenDirectories: ['D:\\work'],
        orders: { 'local:recent': ['local:b', 'local:a'] },
        orderVersion: 1,
    }
    const p = normalize(seed)
    assert.deepEqual(p.hiddenDirectories, seed.hiddenDirectories)
    assert.deepEqual(p.orders, seed.orders)
    assert.equal(p.config.projects.showEmptyProjects, false)
})
test('旧未读徽标迁入标题和项目行，保留顺序、颜色及隐藏状态', () => {
    const p = normalize({
        config: {
            projects: {
                headerSummary: ['running', 'pending', 'error', 'projects', 'sessions'],
                unread: ['number', 'icon'],
                unreadColor: '#123456',
                itemUnread: [],
                itemUnreadZero: true,
            },
        },
    })
    const c = p.config.projects
    assert.deepEqual(c.headerSummary, ['running', 'unread', 'pending', 'error', 'projects', 'sessions'])
    assert.deepEqual(c.headerSummaryParts.unread, ['number', 'dot'])
    assert.equal(c.headerSummaryDotColors.unread, '#123456')
    assert.deepEqual(c.projectSummaryParts.unread, [])
    assert.deepEqual(p.config.recent.headerSummaryParts.unread, ['dot', 'number'])
    assert.deepEqual(normalize(p).config, p.config)
})
test('宿主 Store 发送空变更时保留本地设置', () => {
    let saved: object = {},
        listener!: (value: unknown) => void
    const store = {
        Get: () => saved,
        Set: (value: object) => {
            saved = value
        },
        Changed: {
            Connect: (f: typeof listener) => {
                listener = f
            },
        },
    }
    const p = preferences({ GetService: () => ({ Value: () => store }) }, { Fire() {} })
    p.set({ folded: ['local:project:p'] })
    listener(null)
    assert.deepEqual(p.get().folded, ['local:project:p'])
    listener(undefined)
    assert.deepEqual(p.get().folded, ['local:project:p'])
})
const { palette, valid, patterns } = load('./components/icons')
test('旧配置补全、无重复，项目始终显示', () => {
    const p = normalize({ order: ['projects', 'projects', 'lost'], hidden: ['projects'] })
    assert.deepEqual(p.order, ['projects', 'running', 'unread', 'recent', 'chats'])
    assert.deepEqual(p.hidden, [])
    assert.equal(p.hideNativeSessions, true)
    assert.equal(p.config.recent.maxRows, 5)
    assert.equal(p.config.chats.sort, 4)
})
test('分组独立修改、重置和撤销，兼容旧排序和空部件', () => {
    let p = normalize({
        targets: ['recent', 'chats'],
        config: { recent: { maxRows: 0, sort: 0 }, chats: { maxRows: 17, headerSummaryParts: { pending: [] } } },
    })
    assert.equal(p.config.recent.maxRows, 5)
    assert.equal(p.config.recent.sort, 4)
    assert.deepEqual(p.config.chats.headerSummaryParts.pending, [])
    p = update(p, { only: 'recent', patch: { sort: 1 } })
    p = update(p, { only: 'chats', reset: true })
    assert.equal(p.config.chats.maxRows, 5)
    assert.equal(p.config.recent.sort, 1)
    p = update(p, { undo: true })
    assert.equal(p.config.chats.maxRows, 17)
    assert.equal(p.config.recent.sort, 1)
})
test('拖动和失效记录不会丢失新项目', () => {
    assert.deepEqual(reorder(['a', 'b'], 'a', 'b', 'after'), ['b', 'a'])
    assert.deepEqual(
        ordered([{ key: 'a' }, { key: 'b' }], ['gone', 'b']).map((x: { key: string }) => x.key),
        ['b', 'a'],
    )
})
test('异常顺序记录和设置字段回退为安全数据', () => {
    const p = normalize({
        orders: { local: { old: 1 }, 'local:r': ['local:b', 'bad', 2, 'local:b'], bad: 'x' },
        icons: null,
        flags: [],
    })
    assert.deepEqual(p.orders, { 'local:r': ['local:b', 'bad'] })
    assert.deepEqual(
        ordered([{ key: 'local:b' }, { key: 'local:a' }], p.orders['local:r']).map((x: { key: string }) => x.key),
        ['local:b', 'local:a'],
    )
    assert.deepEqual(
        ordered([{ key: 'a' }], { old: 1 }).map((x: { key: string }) => x.key),
        ['a'],
    )
    assert.deepEqual(p.icons, {})
    assert.deepEqual(p.flags, {})
})
test('会话导航距左侧会话框默认6px，只接受0到999的整数', () => {
    assert.equal(normalize({}).nav.distance, 6)
    assert.equal(normalize({ nav: { distance: 64 } }).nav.distance, 64)
    assert.equal(normalize({ nav: { distance: 0 } }).nav.distance, 0)
    assert.equal(normalize({ nav: { distance: 999 } }).nav.distance, 999)
    assert.equal(normalize({ nav: { distance: -500 } }).nav.distance, -500)
    for (const distance of [-501, 1000, 12.5, '64', null, undefined, NaN])
        assert.equal(normalize({ nav: { distance } }).nav.distance, 6)
})
test('图标色值与取消编辑', () => {
    assert.equal(palette.length, 100)
    assert.equal(patterns.length, 36)
    assert.ok(valid('#00aacc'))
    assert.ok(!valid('#12'))
    const p = normalize({})
    const next = update(p, { icon: 'local:p', value: { color: '#ffffff' } })
    assert.equal(p.icons['local:p'], undefined)
    assert.equal(next.icons['local:p'].color, '#ffffff')
})
test('汇总只保留有效条目、部件、颜色和数量', () => {
    const c = normalize({
        config: {
            chats: {
                headerSummary: ['error', 'projects', 'error'],
                headerSummaryDotColors: { pending: 'bad' },
                maxRows: -2,
            },
        },
    }).config.chats
    assert.deepEqual(c.headerSummary, ['error', 'running', 'unread', 'pending', 'sessions'])
    assert.equal(c.headerSummaryShown.unread, false)
    assert.equal(c.headerSummaryDotColors.pending, '#f97316')
    assert.equal(c.maxRows, 5)
})
