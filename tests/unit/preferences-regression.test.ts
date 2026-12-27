import assert from 'node:assert/strict'
import test from 'node:test'
import { load } from '../helpers/loader.ts'

const { normalize, update } = load('./core/preferences')
const { sessionKey, projectKey, orderKey, orderGroup } = load('./core/keys')
const { paginationTracker } = load('./sidebar/pagination')
const { sessionList } = load('./sidebar/session-list')
const { visibleClockDelay } = load('./sidebar/clock')

test('视口外的运行会话不触发秒级刷新，滚入时按所属分组恢复计时', () => {
    const now = 100000
    const config = { ...normalize({}).config.recent, duration: true, line: false }
    const session = { busy: true, started: now - 3000 }
    const clock = { config, session, group: 'recent' }
    const rows = [...Array(10).fill({ height: 40 }), { height: 40, clock }]
    assert.equal(visibleClockDelay(rows, 0, 160, now), null)
    assert.equal(visibleClockDelay(rows, 280, 160, now), 1)
    clock.group = 'unread'
    assert.equal(visibleClockDelay(rows, 280, 160, now), null)
    Object.assign(config, { line: true, updated: true })
    Object.assign(session, { updated: now - 60000 })
    assert.equal(visibleClockDelay(rows, 280, 160, now), 60.05)
})

test('拖动当前页的会话，保留被日期筛选和分页隐藏的会话顺序', () => {
    const now = 10 * 86400000
    const rows = ['a', 'b', 'c', 'd'].map((key, index) => ({
        key,
        updated: key === 'b' ? 0 : now - index,
    }))
    const preferences = normalize({
        orderVersion: 1,
        orders: { 'local:recent': ['a', 'b', 'c', 'd'] },
        config: { recent: { updatedDays: 1, maxRows: 2 } },
    })
    const store = {
        get: () => preferences,
        set: (patch: object) => Object.assign(preferences, patch),
    }
    const list = sessionList({}, store, {
        group: 'recent',
        key: 'recent',
        server: 'local',
        rows,
        now,
        searching: false,
    })
    assert.deepEqual(list.items, [rows[0], rows[2]])
    assert.equal(list.paged, true)
    list.move('c', 'a', 'before')
    assert.deepEqual(preferences.orders['local:recent'], ['c', 'a', 'b', 'd'])
})

test('所有已发布版本：仅升级当时的默认色，重复读取保留用户改回的历史颜色', () => {
    const running = ['#67C23A', '#06B6D4', '#00AD76', '#009537', '#009F90', '#34C759', '#34C759', '#34C759']
    for (const [index, color] of running.entries()) {
        const version = index + 1
        const unread = version <= 2 ? '#347FEA' : version < 8 ? '#1664FF' : '#218732'
        const raw = {
            defaultsVersion: version,
            config: {
                projects: {
                    headerSummaryDotColors: { running: color, unread },
                    projectSummaryDotColors: { running: '#123456', unread: '#3b82f6' },
                    projectSummaryParts: { pending: [], sessions: ['text', 'number'] },
                },
            },
        }
        const original = structuredClone(raw)
        const p = normalize(raw)
        assert.deepEqual(raw, original)
        const project = p.config.projects
        assert.equal(project.headerSummaryDotColors.running.toLowerCase(), '#34c759')
        assert.equal(project.headerSummaryDotColors.unread.toLowerCase(), '#218732')
        assert.equal(project.projectSummaryDotColors.running, '#123456')
        assert.equal(project.projectSummaryDotColors.unread, '#3b82f6')
        assert.deepEqual(project.projectSummaryParts.pending, [])
        assert.deepEqual(project.projectSummaryParts.sessions, ['text', 'number'])
        project.headerSummaryDotColors.running = color
        project.headerSummaryDotColors.unread = unread
        assert.deepEqual(normalize(p), p)
    }
})

test('非法设置逐项回退，合法的零值、关闭开关和自定义图标保留', () => {
    const p = normalize({
        config: {
            recent: {
                sort: '2',
                format: 99,
                maxRows: 10000,
                relativeDays: -1,
                createdDays: 0,
                updatedDays: 1.5,
                duration: 'false',
                line: false,
                priority: ['pending', 'input'],
            },
        },
        nav: { show: false, length: -1, gap: '14', preview: 'unknown', distance: 0 },
        icons: {
            valid: { shape: 0, rule: 0, color: '#Aa11bB' },
            partial: { shape: 9999, rule: null, color: '#010203' },
            invalid: { shape: -1, rule: 3, color: '#abc' },
        },
    })
    const config = p.config.recent
    assert.equal(config.sort, 4)
    assert.equal(config.format, 0)
    assert.equal(config.maxRows, 5)
    assert.equal(config.relativeDays, 30)
    assert.equal(config.createdDays, 0)
    assert.equal(config.updatedDays, 0)
    assert.equal(config.duration, true)
    assert.equal(config.line, false)
    assert.deepEqual(config.priority, ['input'])
    assert.deepEqual(p.nav, { show: false, length: 17, gap: 10, preview: 'qa', distance: 0 })
    assert.deepEqual(p.icons.valid, { shape: 0, rule: 0, color: '#Aa11bB' })
    assert.deepEqual(p.icons.partial, { color: '#010203' })
    assert.deepEqual(p.icons.invalid, {})
    assert.deepEqual(normalize(p), p)
})

test('项目排列与项目内会话排序沿用不同的键，分组重置及撤销不影响其他列表', () => {
    const project = projectKey('local', 'p')
    const list = orderKey('local', project)
    assert.equal(project, 'local:project:p')
    assert.equal(list, 'local:local:project:p')
    assert.equal(sessionKey('local', 'a'), 'local:a')
    assert.equal(orderGroup(list), 'projects')
    assert.equal(orderGroup('local'), undefined)
    const orders = { local: [project], [list]: ['local:b', 'local:a'], 'local:recent': ['local:a'] }
    const p = normalize({ orders, orderVersion: 1 })
    const reset = update(p, { only: 'projects', reset: true })
    assert.deepEqual(reset.orders, { local: [project], 'local:recent': ['local:a'] })
    assert.deepEqual(update(reset, { undo: true }).orders, orders)
})

test('重绘保留分页，分组配置变化同步清理批量模式快照，切换服务器清理全部分页', () => {
    const sync = paginationTracker()
    const p = normalize({})
    const limits = { recent: 10, 'local:project:p': 15 }
    sync(p, 'local', {})
    const before = { ...limits }
    sync(p, 'local', limits, before)
    assert.deepEqual(limits, { recent: 10, 'local:project:p': 15 })
    const next = update(p, { only: 'projects', patch: { maxRows: 8 } })
    sync(next, 'local', limits, before)
    assert.deepEqual(limits, { recent: 10 })
    assert.deepEqual(before, { recent: 10 })
    sync(next, 'remote', limits)
    assert.deepEqual(limits, {})
})
