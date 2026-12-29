import test from 'node:test'
import assert from 'node:assert/strict'
import { load } from '../helpers/loader.ts'
const { groups } = load('./core/groups')
const { connect } = load('./services/host')
test('Slow refreshes publish before a single trailing pass and ignore pre-removal pages', async () => {
  const releases: Array<() => void> = []
  let requests = 0
  const services = {
    Servers: { Current: () => 'local' },
    Sessions: { List: () => [], Routed: () => null },
    System: { Now: () => 100 },
    Server: {
      RequestAsync: async (_: string, path: string) => {
        if (path === '/api/project') return { ok: true, json: [] }
        requests++
        await new Promise<void>((resolve) => releases.push(resolve))
        return { ok: true, json: { data: [{ id: 'a' }, { id: 'b' }] } }
      },
    },
  }
  const host = connect({ GetService: (key: keyof typeof services) => services[key] }, () => {})
  const first = host.refresh()
  const more = Array.from({ length: 10 }, () => host.refresh())
  await new Promise((resolve) => setImmediate(resolve))
  assert.equal(requests, 1)
  host.remove('local:a')
  releases.shift()!()
  await first
  assert.deepEqual(
    host.snapshot().sessions.map((s: { id: string }) => s.id),
    ['b'],
  )
  await new Promise((resolve) => setImmediate(resolve))
  releases.shift()!()
  await Promise.all(more)
  assert.equal(requests, 2)
  assert.equal(host.snapshot().sessions.length, 2)
})

test('Session pagination crosses duplicate pages and stops on repeated cursors', async () => {
  const pages = ['a', 'a', 'b']
  let n = 0
  const services = {
    Servers: { Current: () => 'local' },
    Sessions: { List: () => [], Routed: () => null },
    System: { Now: () => 100 },
    Server: {
      EncodeUri: encodeURIComponent,
      RequestAsync: async (_: string, path: string) => ({
        ok: true,
        json:
          path === '/api/project'
            ? []
            : {
                data: [{ id: pages[n++] }],
                cursor: { next: String(Math.min(n, 2)) },
              },
      }),
    },
  }
  const host = connect({ GetService: (key: keyof typeof services) => services[key] }, () => {})
  await host.refresh()
  assert.equal(n, 3)
  assert.equal(host.snapshot().sessions.length, 2)
})
import { fixture } from '../helpers/fixture.ts'
function statusHost(data: object[], known: object[] = [], now = () => 100) {
  const listeners: { prefix: string; f: Function }[] = [],
    calls: string[] = []
  let changes = 0
  const services = {
    Servers: { Current: () => 'local' },
    Sessions: { List: () => known, Routed: () => null },
    System: { Now: now },
    Server: {
      OnEvent: (prefix: string) => ({ Connect: (f: Function) => listeners.push({ prefix, f }) }),
      RequestAsync: async (_: string, path: string) => {
        calls.push(path)
        return { ok: true, json: path === '/api/project' ? [] : { data } }
      },
    },
  }
  const host = connect({ GetService: (k: keyof typeof services) => services[k] }, () => changes++)
  function emit(type: string, data: object, serverId = 'local') {
    for (const { prefix, f } of listeners) if (type.startsWith(prefix)) f({ type, data, serverId })
  }
  const flags = () =>
    host
      .snapshot()
      .sessions.map((x: { id: string; pending: boolean; error: boolean }) => [x.id, x.pending, x.error])
  return { host, emit, flags, calls, changes: () => changes }
}
test('Cached snapshots detect in-place renames, equal-size replacements and early busy changes', async () => {
  const session = { id: 'a', serverId: 'local', title: 'one', busy: false }
  const { host } = statusHost([{ id: 'a' }], [session])
  await host.refresh()
  const first = host.snapshot(true)
  assert.equal(host.snapshot(true), first)
  assert.notEqual(host.snapshot(), first)
  session.title = 'two'
  assert.equal(host.snapshot(true).sessions[0].title, 'two')
  session.busy = true
  assert.equal(host.snapshot(true).sessions[0].started, 100)
  assert.equal(host.observe(session), true)
  session.id = 'b'
  assert.equal(host.snapshot(true).sessions.length, 2)
})
test('Duplicate notifications skip redraws without losing status changes or early renames', async () => {
  const s = { id: 'a', serverId: 'local', busy: false, title: 'A', status: 'idle' }
  const { host, changes } = statusHost([{ id: 'a' }], [s])
  await host.refresh()
  const first = host.snapshot(true)
  const n = changes()
  for (let i = 0; i < 100; i++) host.observe({ ...s, version: i })
  assert.equal(changes(), n)
  assert.equal(host.snapshot(true), first)
  host.observe({ ...s, title: 'B' })
  host.snapshot(true)
  s.title = 'B'
  host.observe(s)
  assert.equal(host.snapshot(true).sessions[0].title, 'B')
  s.status = 'error'
  host.observe(s)
  assert.equal(host.snapshot(true).sessions[0].error, true)
  assert.equal(changes(), n + 3)
})
test('Identical responses skip redraws while timing, unread, membership, replacement and host changes propagate', async () => {
  const row = { id: 'a', title: 'A', projectID: 'p', time: { updated: 10, idle: 5, viewed: 0 } }
  const local = { id: 'b', serverId: 'local', title: 'B', busy: true }
  const { host, changes, calls } = statusHost([row], [local])
  await host.refresh()
  let last = host.snapshot(true)
  const baseline = changes()
  await host.refresh()
  assert.equal(calls.length, 4)
  assert.equal(changes(), baseline)
  assert.equal(host.snapshot(true), last)
  for (const change of [
    () => row.time.updated++,
    () => (row.time.viewed = 5),
    () => (row.title = 'renamed'),
    () => (row.projectID = 'other'),
    () => (row.id = 'c'),
    () => (local.title = 'local update'),
  ]) {
    const n = changes()
    change()
    await host.refresh()
    assert.equal(changes(), n + 1)
    const next = host.snapshot(true)
    assert.notEqual(next, last)
    assert.deepEqual(next, host.snapshot())
    last = next
  }
})
test('New runs exclude idle time even when the list updates before the event', async () => {
  let now = 90000
  const session = { id: 'a', serverId: 'local', busy: false }
  const { host } = statusHost([{ id: 'a', time: { busy: 10000, idle: 20000 } }], [session], () => now)
  await host.refresh()
  const row = () => host.snapshot().sessions[0]
  session.busy = true
  assert.equal(row().started, now)
  assert.equal(row().duration, undefined)
  now += 2000
  assert.equal(host.observe(session), true)
  assert.equal(host.observe(session), false)
  assert.equal(now - row().started, 2000)
  session.busy = false
  host.observe(session)
  assert.equal(row().duration, 2000)
  now += 60000
  session.busy = true
  host.observe(session)
  assert.equal(row().started, now)
})

test('Late busy snapshots cannot replace the current start or distort runs already in progress', async () => {
  let now = 20000
  const session = { id: 'a', serverId: 'local', busy: true }
  const { host } = statusHost([{ id: 'a', time: { busy: 10000 } }], [session], () => now)
  await host.refresh()
  const start = () => host.snapshot().sessions[0].started
  assert.equal(start(), 10000)
  session.busy = false
  host.observe(session)
  const pending = host.refresh()
  now = 90000
  session.busy = true
  host.observe(session)
  await pending
  assert.equal(start(), 90000)
})

test('Only completed failures count as errors, excluding busy, interrupted and stale results', async () => {
  const h = statusHost([
    { id: 'a', outcome: 'failed' },
    { id: 'b', outcome: 'interrupted' },
    { id: 'c', time: { busy: 2, idle: 1 }, outcome: 'failed' },
    { id: 'd' },
  ])
  await h.host.refresh()
  assert.deepEqual(h.flags(), [
    ['a', false, true],
    ['b', false, false],
    ['c', false, false],
    ['d', false, false],
  ])
  assert.deepEqual(h.calls, ['/api/project', '/api/session?archived=false&limit=100'])
})
test('Switching from permission to question keeps the timer paused and excludes both waits', async () => {
  let now = 35000
  const s = { id: 'a', serverId: 'local', busy: true, status: 'busy' }
  const { host } = statusHost([{ id: 'a', time: { busy: 10000 } }], [s], () => now)
  await host.refresh()
  const row = () => host.snapshot(true).sessions[0]
  const { counts, nextClockDelay } = load('./core/query')
  assert.equal(now - row().started, 25000)
  s.status = 'waiting-permission'
  host.observe(s)
  assert.equal(row().pausedMs, 25000)
  assert.equal(counts([row()]).running, 0)
  assert.equal(counts([row()]).pending, 1)
  assert.equal(nextClockDelay([row()], [{ duration: true, line: false }], now), null)
  now += 60000
  s.status = 'waiting-question'
  host.observe(s)
  assert.equal(row().pausedMs, 25000)
  now += 60000
  s.status = 'busy'
  host.observe(s)
  assert.equal(row().pausedMs, undefined)
  now += 5000
  assert.equal(now - row().started, 30000)
  s.busy = false
  s.status = 'idle'
  host.observe(s)
  assert.equal(row().duration, 30000)
  now += 10000
  s.busy = true
  s.status = 'busy'
  host.observe(s)
  assert.equal(row().started, now)
})
test('Nested agent waits leave the parent running and overlapping requests deduct only parent time', async () => {
  let now = 2000
  const s = { id: 'a', serverId: 'local', busy: true, status: 'busy' }
  const { host, emit } = statusHost(
    [
      { id: 'a', time: { busy: 1000 } },
      { id: 'sub', parentID: 'a' },
      { id: 'child', parentID: 'sub' },
    ],
    [s],
    () => now,
  )
  await host.refresh()
  const row = () => host.snapshot(true).sessions.find((r: { id: string }) => r.id === 'a')
  emit('permission.asked', { sessionID: 'child', id: 'p' })
  assert.equal(row().pending, true)
  assert.equal(row().pausedMs, undefined)
  assert.equal(groups(host.snapshot(true)).running.length, 1)
  now += 5000
  s.status = 'waiting-permission'
  host.observe(s)
  assert.equal(now - row().started, 6000)
  assert.equal(row().pausedMs, undefined)
  emit('permission.asked', { sessionID: 'a', id: 'q' })
  assert.equal(row().pausedMs, 6000)
  now += 20000
  emit('permission.replied', { sessionID: 'a', requestID: 'q' })
  assert.equal(row().pending, true)
  assert.equal(row().pausedMs, undefined)
  now += 3000
  assert.equal(now - row().started, 9000)
})
test('Live GUI status supersedes stale outcomes and clears flags on answer, resume or retry', async () => {
  const s: { id: string; serverId: string; busy: boolean; status?: string } = {
    id: 'a',
    serverId: 'local',
    busy: true,
  }
  const h = statusHost([{ id: 'a', outcome: 'failed' }], [s])
  await h.host.refresh()
  for (const status of ['waiting-permission', 'waiting-question', 'busy', 'error', 'idle']) {
    s.status = status
    s.busy = !['error', 'idle'].includes(status)
    h.host.observe(s)
    assert.deepEqual(h.flags(), [['a', status.startsWith('waiting-'), status === 'error']])
  }
})
test('Legacy hosts resolve requests individually, ignore foreign events and clear waits on completion', async () => {
  const h = statusHost([{ id: 'a' }], [{ id: 'a', serverId: 'local', busy: false }])
  await h.host.refresh()
  const data = { sessionID: 'a', id: 'f' }
  h.emit('permission.asked', { ...data, id: 'p' })
  h.emit('form.created', { form: data })
  h.emit('permission.replied', { sessionID: 'a', requestID: 'p' })
  h.emit('form.cancelled', data, 'remote')
  assert.deepEqual(h.flags(), [['a', true, false]])
  h.emit('form.replied', data)
  assert.deepEqual(h.flags(), [['a', false, false]])
  h.emit('form.created', { form: data })
  h.emit('form.cancelled', data)
  assert.deepEqual(h.flags(), [['a', false, false]])
  h.emit('permission.asked', data)
  assert.deepEqual(h.flags(), [['a', true, false]])
  h.emit('session.execution.failed', data)
  assert.deepEqual(h.flags(), [['a', false, true]])
  h.emit('session.execution.started', data)
  assert.deepEqual(h.flags(), [['a', false, false]])
  assert.ok(h.changes() > 1)
  assert.equal(h.calls.length, 2)
})
test('Scratch sessions stay out of Projects and Recent and match projectless searches', () => {
  const id = 'scratch-5f6ec011-61dd-4cea-8576-3e85315e9c7a'
  const snap = { server: 'local', projects: [{ id }], sessions: [{ id: 'x', title: 'chat', projectId: id }] }
  const g = groups(snap)
  assert.deepEqual([g.projects.length, g.recent.length, g.chats.length], [0, 0, 1])
  assert.equal(load('./core/query').search(snap, { scope: 2, text: 'chat' }).rows.length, 1)
})

test('Projects remain distinct by ID, retain empty entries and exclude standalone chats from Recent', () => {
  const g = groups({
    server: 'local',
    projects: [
      { id: '1', name: '同名' },
      { id: '2', name: '同名' },
    ],
    sessions: [
      { id: 'a', projectId: '1' },
      { id: 'a', serverId: 'other' },
      { id: 'b', busy: true },
      { id: 'c', parentId: 'a' },
    ],
  })
  assert.deepEqual(
    g.recent.map((x: { key: string }) => x.key),
    ['local:a'],
  )
  assert.equal(g.projects.length, 2)
  assert.deepEqual(g.projects[1].children, [])
  assert.equal(g.chats.length, 1)
  assert.equal(g.chats[0].key, g.running[0].key)
})

test('Active sessions on other servers cannot clear local unread flags for matching IDs', async () => {
  const app = fixture()
  await app.ready
  const { Sessions } = app.services
  Sessions.Routed = () => ({ id: 'a', serverId: 'remote' })
  Sessions.List = () => [{ id: 'a', serverId: 'local', busy: false, updated: 3, title: 'Demo', projectId: 'p' }]
  Sessions.Changed.Fire({ id: 'a', serverId: 'local', busy: true })
  Sessions.Changed.Fire({ id: 'a', serverId: 'local', busy: false })
  assert.ok(app.render().some((n) => n.key === 'unread-local:a'))
})
test('New chats obtain a scratch directory before opening a projectless draft', async () => {
  const calls: { method: string; path: string; opts: unknown }[] = [],
    opened: object[] = []
  const services = {
    Servers: { Current: () => 'local' },
    Sessions: {},
    Tabs: {
      Open: (spec: object) => {
        opened.push(spec)
        return 'draft'
      },
    },
    Toast: { Show: () => {} },
    Server: {
      RequestAsync: async (method: string, path: string, _body: unknown, opts: unknown) => {
        calls.push({ method, path, opts })
        return { ok: true, json: { directory: 'D:/scratch/example' } }
      },
    },
  }
  const host = connect({ GetService: (k: keyof typeof services) => services[k] }, () => {})
  assert.equal(await host.createChat(), 'draft')
  assert.equal(calls[0].path, '/api/experimental/location/scratch')
  assert.equal(calls[0].method, 'POST')
  assert.deepEqual(opened, [{ server: 'local', directory: 'D:/scratch/example' }])
})
test('Scratch failures and server switches never open a default-project draft', async () => {
  let server = 'local',
    release!: (data: { ok: boolean; json: object }) => void
  const opened = [],
    messages: string[] = []
  const services = {
    Servers: { Current: () => server },
    Sessions: {},
    Tabs: { Open: (spec: object) => opened.push(spec) },
    Toast: { Show: (x: { title: string }) => messages.push(x.title) },
    Server: { RequestAsync: async (): Promise<{ ok: boolean; json?: object }> => ({ ok: false }) },
  }
  const host = connect({ GetService: (k: keyof typeof services) => services[k] }, () => {})
  assert.equal(await host.createChat(), null)
  assert.equal(opened.length, 0)
  assert.equal(messages.length, 1)
  services.Server.RequestAsync = () =>
    new Promise((r) => {
      release = r
    })
  const pending = host.createChat()
  server = 'other'
  release({ ok: true, json: { directory: 'D:/scratch' } })
  assert.equal(await pending, null)
  assert.equal(opened.length, 0)
})
test('Late projects cannot leak across servers and session and draft opens specify the server', async () => {
  let server = 'local',
    release!: () => void,
    opened
  const services = {
    Servers: { Current: () => server },
    Sessions: { List: () => [], Routed: () => null },
    System: { Now: () => 100 },
    Tabs: {
      Open: (x: object) => {
        opened = x
        return 'tab'
      },
    },
    Server: {
      RequestAsync: async (_: string, path: string, _body: unknown, opt: { server: string }) => {
        if (path === '/api/project' && opt.server === 'local') await new Promise<void>((r) => (release = r))
        return {
          ok: true,
          json:
            path === '/api/project'
              ? [{ id: opt.server, canonical: 'D:/proj' }]
              : { data: [{ id: 'a', time: { idle: 7, viewed: 1 } }] },
        }
      },
    },
  }
  const host = connect({ GetService: (k: keyof typeof services) => services[k] }, () => {})
  const old = host.refresh()
  server = 'remote'
  await host.refresh()
  release()
  await old
  const snap = host.snapshot()
  assert.equal(snap.server, 'remote')
  assert.equal(snap.projects[0].id, 'remote')
  assert.equal(snap.sessions[0].unread, true)
  host.open(snap.sessions[0])
  assert.deepEqual(opened, { server: 'remote', sessionId: 'a' })
  host.create(snap.projects[0])
  assert.deepEqual(opened, { server: 'remote', directory: 'D:/proj' })
})
