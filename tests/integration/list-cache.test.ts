import test from 'node:test'
import assert from 'node:assert/strict'
import { fixture } from '../helpers/fixture.ts'

test('跨服务器事件不拉取分页，本服重复响应保留原侧栏，项目改名触发更新', async () => {
    let fire!: (e: { serverId: string }) => void
    let requests = 0
    let name = 'demo'
    const a = fixture({
        cacheMemo: true,
        beforeInit(s) {
            const signal = s.Server.OnEvent
            s.Server.OnEvent = (type: string) => {
                const event = signal()
                if (type === 'session.updated') fire = event.Fire
                return event
            }
            s.Server.RequestAsync = async (_: string, path: string) => {
                requests++
                return { ok: true, json: path === '/api/project' ? [{ id: 'p', name }] : { data: [] } }
            }
        },
    })
    await a.ready
    const list = () => a.render().find((n) => n.key === 'sidebar-scroll')
    const first = list()
    assert.ok(first)
    fire({ serverId: 'other' })
    await a.tick()
    assert.equal(requests, 2)
    fire({ serverId: 'local' })
    await a.tick()
    assert.equal(requests, 4)
    assert.equal(list(), first)
    name = 'renamed'
    fire({ serverId: 'local' })
    await a.tick()
    assert.notEqual(list(), first)
})

test('连续十次秒级刷新复用分组、统计和排序，日期到期仍移除会话', async () => {
    const day = 86400000
    let now = day - 10000
    const a = fixture({
        cacheMemo: true,
        seed: { config: { recent: { updatedDays: 1, keep: false, line: true, updated: true, format: 1 } } },
        beforeInit(s) {
            s.System.Now = () => now
            s.Sessions.List = () => [{ id: 'b', serverId: 'local', updated: day - 10000, title: 'Chat' }]
        },
    })
    await a.ready
    const calls = { groups: 0, eligible: 0, counts: 0 }
    for (const name of Object.keys(calls) as (keyof typeof calls)[]) {
        const module = a.load(name === 'groups' ? './core/groups' : './core/query')
        const run = module[name]
        module[name] = (...args: unknown[]) => { calls[name]++; return run(...args) }
    }
    const demos = () => a.render().filter((n) => n.text === 'Demo').length
    const initial = demos()
    const baseline = { ...calls }
    assert.ok(initial && calls.groups && calls.eligible && calls.counts)
    for (let i = 0; i < 10; i++) {
        now += 1000
        await a.tick()
        assert.equal(demos(), initial)
        assert.ok(a.render().some((n) => n.text?.includes(`${i + 1} 秒前更新`)))
    }
    assert.deepEqual(calls, baseline)
    now = day + 2
    await a.tick()
    assert.equal(demos(), initial)
    now++
    await a.tick()
    assert.equal(demos(), initial - 1)
    assert.ok(calls.eligible > baseline.eligible)
})
