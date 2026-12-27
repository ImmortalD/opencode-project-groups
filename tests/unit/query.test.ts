import test from 'node:test'
import assert from 'node:assert/strict'
import { load } from '../helpers/loader.ts'
const { search, visible, stamp, elapsed, line, counts } = load('./core/query')
const { normalize } = load('./core/preferences')
const { transition } = load('./core/status')
test('日期到期采用最早有效阈值，跳过已过期、保留、搜索及状态组', () => {
    const { eligible, DAY_MS } = load('./core/query')
    const cfg = normalize({ config: { recent: { keep: true, updatedDays: 1, createdDays: 2 } } }).config.recent
    const rows = [
        { updated: 0 },
        { updated: 2, pin: true },
        { updated: 3, busy: true },
        { updated: 4, unread: true },
        { updated: DAY_MS + 10, created: 6 },
        { updated: DAY_MS + 7 },
        {},
    ]
    const deadline = (now: number, status = false, search = false) => {
        const expiry = { at: Infinity }
        eligible(rows, cfg, now, status, search, undefined, expiry)
        return expiry.at
    }
    const now = 2 * DAY_MS + 6
    assert.equal(deadline(now), now + 1)
    assert.equal(deadline(now + 1), now + 2)
    assert.equal(deadline(now + 2), Infinity)
    assert.equal(deadline(now, true), Infinity)
    assert.equal(deadline(now, false, true), Infinity)
})
test('旧的部分手动顺序排在未记录的会话之前', () => {
    const c = normalize({ config: { recent: { sort: 0, maxRows: 1 } } }).config.recent
    const rows = [
        { key: 'a', updated: 2 },
        { key: 'b', updated: 1 },
    ]
    assert.deepEqual(visible(rows, c, 10, false, ['b']), [rows[1]])
})
test('置顶也占名额，状态组忽略时间和优先排序', () => {
    const rows = [
        { id: 'old', updated: 2 },
        { id: 'new', updated: 3 },
        { id: 'pin', pin: true, updated: 1 },
    ]
    const cfg = { sort: 4, keep: true, maxRows: 1, priority: [] }
    assert.deepEqual(
        visible(rows, cfg, 10).map((x: { id: string }) => x.id),
        ['pin'],
    )
    assert.equal(
        visible(
            rows.map((x) => ({ ...x, busy: true })),
            cfg,
            10,
            true,
        ).length,
        1,
    )
    assert.deepEqual(
        visible(
            [{ updated: 1, unread: true }, { updated: 2 }],
            { ...cfg, priority: ['unread'], updatedDays: 1 },
            90000000,
            true,
        ),
        [{ updated: 2 }],
    )
    assert.equal(visible(rows, { ...cfg, updatedDays: 1 }, 90000000).length, 1)
})
test('搜索范围、全词与非法表达式', () => {
    const s = {
        sessions: [
            { title: 'Cat', projectId: 'a', id: 1 },
            { title: 'cat2', id: 2 },
        ],
        active: 1,
    }
    assert.ok(search(s, { text: '[', regex: true }).error)
    assert.equal(search(s, { text: 'cat', word: true }).rows.length, 1)
    assert.equal(search(s, { text: 'cat', scope: 2 }).rows[0].id, 2)
    assert.equal(search(s, { text: 'cat', cc: true, scope: 1 }).rows.length, 0)
})
test('全词正则在同一起点尝试较长分支和懒惰量词', () => {
    const find = (title: string, text: string) =>
        search({ sessions: [{ title }] }, { text, regex: true, word: true }).rows[0]?.match
    assert.deepEqual(find('JavaScript', 'Java|JavaScript'), [0, 10])
    assert.deepEqual(find('xJava Java', 'J.*?'), [6, 10])
    assert.equal(find('JavaScript2', 'Java|JavaScript'), undefined)
})
test('智能时间保留边界、耗时不猜测', () => {
    assert.equal(stamp(0, 2592000000, { format: 0, relativeDays: 30 }), '30 天前')
    assert.equal(stamp(0, 2592000001, { format: 0, relativeDays: 30 }), '1970-01-01')
    assert.equal(elapsed(3601000), '01:00:01')
    assert.equal(elapsed(undefined), '')
})
test('日期格式与创建、更新标签之间保留空格', () => {
    const cfg = {
        line: true,
        created: true,
        updated: true,
        createdLabel: true,
        updatedLabel: true,
        reverse: false,
        format: 2,
    }
    assert.equal(
        line({ created: 0, updated: 0 }, 100000, cfg, () => 0),
        '1970-01-01 创建 · 1970-01-01 更新',
    )
})
test('汇总按会话和真实项目计数', () => {
    assert.deepEqual(
        counts([
            { projectId: 'a', pending: 'permission', busy: true },
            { projectId: 'a', pending: 'question', error: true, input: true },
            { projectId: 'global', unread: true },
        ]),
        { projects: 1, sessions: 3, running: 1, unread: 1, pending: 2, error: 1, input: 1 },
    )
})
test('优先排序支持正在输入并按勾选顺序重排', () => {
    const rows = [
        { key: 'unread', updated: 30, unread: true },
        { key: 'input', updated: 10, input: true },
        { key: 'both', updated: 20, input: true, unread: true },
        { key: 'pin', updated: 1, input: true, pin: true },
    ]
    const cfg = { sort: 4, keep: true, maxRows: 5, priority: ['input', 'unread'] }
    assert.deepEqual(
        visible(rows, cfg, 1000).map((x: { key: string }) => x.key),
        ['pin', 'both', 'input', 'unread'],
    )
    assert.deepEqual(
        visible(rows, { ...cfg, priority: ['unread', 'input'] }, 1000).map((x: { key: string }) => x.key),
        ['pin', 'unread', 'both', 'input'],
    )
})
test('流式更新不重置，后台完成标记未读，打开清除', () => {
    const start = transition({ busy: false }, { busy: true }, 10)
    const stream = transition(start, { busy: true }, 300)
    const end = transition(stream, { busy: false }, 1010)
    assert.equal(end.duration, 1000)
    assert.equal(end.unread, true)
    assert.equal(transition(end, { active: true }, 1020).unread, false)
    assert.equal(transition(undefined, { busy: true }, 10).started, undefined)
})
