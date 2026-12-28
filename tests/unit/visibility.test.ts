import test from 'node:test'
import assert from 'node:assert/strict'
import { load } from '../helpers/loader.ts'
const { normalize } = load('./core/preferences')
const { groups, decorate } = load('./core/groups')

test('Directory rules filter all five groups before counting and preserve similarly prefixed paths', () => {
    const snap = {
        server: 'local',
        projects: [
            { id: 'p', directory: 'D:/Work/Multica/a' },
            { id: 'empty', directory: 'D:/Work/multica' },
            { id: 'ok', directory: 'D:/Work/multica-tools' },
        ],
        sessions: [
            { id: 'a', projectId: 'p' },
            { id: 'b', directory: 'd:/work/multica/chat' },
            { id: 'c', directory: 'D:/Work/multica/sub', projectId: 'ok' },
            { id: 'd', projectId: 'ok' },
            { id: 'e', directory: 'D:/other' },
        ].map((x) => ({ ...x, busy: true, error: true })),
    }
    const g = groups(decorate(snap, normalize({ hiddenDirectories: ['D:\\Work\\multica\\'] })))
    const ids = (rows: { id: string }[]) => rows.map((r) => r.id)
    assert.deepEqual(ids(g.projects), ['ok'])
    assert.deepEqual(ids(g.projects[0].children), ['d'])
    assert.deepEqual(ids(g.recent), ['d'])
    assert.deepEqual(ids(g.chats), ['e'])
    for (const rows of [g.running, g.unread]) assert.deepEqual(ids(rows), ['d', 'e'])
    assert.equal(groups(decorate(snap, normalize({}))).running.length, 5)
})
