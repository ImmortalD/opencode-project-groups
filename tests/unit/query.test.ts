import test from 'node:test'
import assert from 'node:assert/strict'
import { load } from '../helpers/loader.ts'
const { search, visible, stamp, elapsed, line, counts } = load('./core/query')
const { normalize } = load('./core/preferences')
const { transition } = load('./core/status')
test('Expiry uses the earliest applicable cutoff and skips expired, retained, search and status rows', () => {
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
test('Partial manual orders place recorded sessions before unlisted ones', () => {
    const c = normalize({ config: { recent: { sort: 0, maxRows: 1 } } }).config.recent
    const rows = [
        { key: 'a', updated: 2 },
        { key: 'b', updated: 1 },
    ]
    assert.deepEqual(visible(rows, c, 10, false, ['b']), [rows[1]])
})
test('Pins consume page slots and status groups ignore date filters and priority', () => {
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
test('Search handles scopes, whole words and invalid expressions', () => {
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
test('Whole-word regex retries longer alternatives and lazy quantifiers at the same offset', () => {
    const find = (title: string, text: string) =>
        search({ sessions: [{ title }] }, { text, regex: true, word: true }).rows[0]?.match
    assert.deepEqual(find('JavaScript', 'Java|JavaScript'), [0, 10])
    assert.deepEqual(find('xJava Java', 'J.*?'), [6, 10])
    assert.equal(find('JavaScript2', 'Java|JavaScript'), undefined)
})
test('Smart time includes the cutoff and leaves unknown durations unset', () => {
    assert.equal(stamp(0, 2592000000, { format: 0, relativeDays: 30 }), '30 天前')
    assert.equal(stamp(0, 2592000001, { format: 0, relativeDays: 30 }), '1970-01-01')
    assert.equal(elapsed(3601000), '01:00:01')
    assert.equal(elapsed(undefined), '')
})
test('Date labels retain a space before creation and update values', () => {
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
test('Summaries count sessions and distinct real projects', () => {
    assert.deepEqual(
        counts([
            { projectId: 'a', pending: 'permission', busy: true },
            { projectId: 'a', pending: 'question', error: true, input: true },
            { projectId: 'global', unread: true },
        ]),
        { projects: 1, sessions: 3, running: 1, unread: 1, pending: 2, error: 1, input: 1 },
    )
})
test('Typing priority follows the selected order', () => {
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
test('Streaming preserves start time, background completion marks unread and opening clears it', () => {
    const start = transition({ busy: false }, { busy: true }, 10)
    const stream = transition(start, { busy: true }, 300)
    const end = transition(stream, { busy: false }, 1010)
    assert.equal(end.duration, 1000)
    assert.equal(end.unread, true)
    assert.equal(transition(end, { active: true }, 1020).unread, false)
    assert.equal(transition(undefined, { busy: true }, 10).started, undefined)
})
