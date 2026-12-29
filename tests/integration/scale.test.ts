import test from 'node:test'
import assert from 'node:assert/strict'
import { load } from '../helpers/loader.ts'
import { fixture } from '../helpers/fixture.ts'

test('Navigation settings skip session reads and icon search reuses the preview model', async () => {
  let reads = 0
  const app = fixture({
    beforeInit(s) {
      s.Sessions.List = () => {
        reads++
        return []
      }
    },
  })
  await app.ready
  const render = () => app.render('groups')
  const change = (value: string) =>
    render()
      .find((n) => n.kind === 'tabs')!
      .onChange({ value })
  change('nav')
  reads = 0
  for (let i = 0; i < 20; i++) render()
  assert.equal(reads, 0)
  change('icons')
  for (let i = 0; i < 10; i++) render()
  assert.equal(reads, 1)
  app.services.Sessions.Changed.Fire({ serverId: 'local', id: 'a', title: 'Updated' })
  render()
  assert.equal(reads, 2)
})

const { actions } = load('./services/actions')
const { preferences } = load('./core/preferences')

test('Failed preferences writes keep local edits, warn once and retry on the next change', () => {
  let fail = true,
    warnings = 0,
    changes = 0
  let saved: { initials: boolean; animateRunning: boolean } | undefined
  const value = {
    Get: () => ({}),
    Changed: { Connect() {} },
    Set: (next: typeof saved) => {
      if (fail) throw Error('Store unavailable')
      saved = next
    },
  }
  const store = preferences(
    { GetService: () => ({ Value: () => value, Show: () => warnings++ }) },
    { Fire: () => changes++ },
  )
  store.set({ initials: false })
  store.set({ animateRunning: false })
  assert.equal(store.get().initials, false)
  assert.equal(warnings, 1)
  fail = false
  store.set({ sidebarHeight: 240 })
  assert.equal(saved?.initials, false)
  assert.equal(saved?.animateRunning, false)
  assert.equal(changes, 3)
})

test('A 1500-row unread batch commits a single preferences snapshot', async () => {
  let writes = 0,
    changes = 0
  const value = { Get: () => ({}), Set: () => writes++, Changed: { Connect() {} } }
  const store = preferences({ GetService: () => ({ Value: () => value }) }, { Fire: () => changes++ })
  const api = { EncodeUri: encodeURIComponent, Changed: value.Changed }
  const ops = actions({ current: () => 'local', svc: () => api }, store)
  const rows = Array.from({ length: 1500 }, (_, i) => ({ id: String(i), key: `local:${i}`, serverId: 'local' }))
  const result = await ops.run(
    rows,
    rows.map((row) => row.key),
    'unread',
  )
  assert.equal(result.succeeded.length, rows.length)
  assert.equal(Object.keys(store.get().flags).length, rows.length)
  assert.deepEqual([writes, changes], [1, 1])
})

test('Partial read success preserves concurrent edits and leaves rejected rows unchanged', async () => {
  let flags: Record<string, object> = { 'local:b': { unread: true } }
  const store = {
    get: () => ({ flags }),
    set: (next: { flags: typeof flags }) => {
      flags = next.flags
    },
  }
  const api = {
    Changed: { Connect() {} },
    EncodeUri: encodeURIComponent,
    CanWrite: () => true,
    RequestAsync: async (_: string, path: string) => {
      flags['local:a'] = { pin: true }
      return { ok: path.endsWith('/a/view') }
    },
  }
  const ops = actions({ current: () => 'local', svc: () => api, refresh() {}, notify() {} }, store)
  const rows = ['a', 'b'].map((id) => ({ id, key: `local:${id}`, serverId: 'local', idle: 10 }))
  const result = await ops.run(
    rows,
    rows.map((row) => row.key),
    'read',
  )
  assert.deepEqual(result.failed, ['local:b'])
  assert.deepEqual(flags, { 'local:a': { pin: true, idle: 10, unread: false }, 'local:b': { unread: true } })
})
