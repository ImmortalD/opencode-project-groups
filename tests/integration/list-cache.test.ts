import test from 'node:test'
import assert from 'node:assert/strict'
import { fixture } from '../helpers/fixture.ts'

test('Foreign native changes skip local reads and unrelated sessions keep the current rail', async () => {
  let requests = 0,
    lists = 0
  const app = fixture({
    cacheMemo: true,
    beforeInit(s) {
      const request = s.Server.RequestAsync
      s.Server.RequestAsync = (...args: unknown[]) => {
        requests++
        return request(...args)
      }
      s.Sessions.List = () => {
        lists++
        return []
      }
      s.Sessions.Routed = () => ({ id: 'a', serverId: 'local' })
      s.Timeline.Turns = () => [{ messageId: 'q', role: 'user', text: 'Question' }]
    },
  })
  await app.ready
  const rail = () => app.render('window.overlay', { width: 1200, height: 800 }).find((n) => n.key === 'question-q')
  rail()
  await app.tick()
  const before = rail()
  assert.ok(before)
  app.render()
  const baseline = [requests, lists]
  for (let i = 0; i < 20; i++) {
    app.services.Sessions.Changed.Fire({ id: 'other', serverId: 'remote', busy: true })
    app.render()
  }
  await app.tick()
  assert.deepEqual([requests, lists], baseline)
  for (let i = 0; i < 20; i++) {
    app.services.Sessions.Changed.Fire({ id: 'other', serverId: 'local', title: String(i) })
    assert.equal(rail(), before)
  }
})

test('Foreign events skip fetches, duplicate responses preserve the sidebar and project renames refresh it', async () => {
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

test('Ten clock ticks reuse groups, counts and ordering while still expiring dated rows', async () => {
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
    module[name] = (...args: unknown[]) => {
      calls[name]++
      return run(...args)
    }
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
