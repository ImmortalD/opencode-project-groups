import test from 'node:test'
import assert from 'node:assert/strict'
import { fixture } from '../helpers/fixture.ts'
import { required } from '../helpers/required.ts'

const projectTab = { kind: 'draft', id: 't', server: 'local', directory: 'D:/demo' }
const draftRow = 'local:project:p-draft-t'

test('New drafts stay visible across redraws when pins fill the first page', async () => {
  const a = fixture({
    seed: { flags: { 'local:a': { pin: true } }, config: { projects: { maxRows: 1 } } },
    beforeInit(s) {
      s.Tabs.List = () => [{ ...projectTab, active: true }]
    },
  })
  await a.ready
  for (let i = 0; i < 2; i++) {
    const keys = a.render().map((n) => n.key)
    assert.ok(keys.includes('local:project:p-local:a'))
    assert.ok(keys.indexOf(draftRow) > keys.indexOf('local:project:p-local:a'))
  }
})

test('Mixed batches target drafts by tab and protect cancelled or already sent drafts from deletion', async () => {
  let tabs: object[] = [projectTab]
  const closed: string[] = []
  const a = fixture({
    beforeInit(s) {
      s.Tabs.List = () => tabs
      s.Tabs.Close = (id: string) => {
        closed.push(id)
        tabs = []
        s.Tabs.Changed.Fire()
      }
    },
  })
  await a.ready
  const { Dialog, Tabs } = a.services
  const row = (key: string) => required(a.render().find((n) => n.key === key))
  const act = (id: string) => {
    a.services.Menu = { OpenAsync: async () => id }
    return row('batch-toolbar').onContextMenu({})
  }
  required(a.render().find((n) => n.label === '项目 · 批量选择')).onPress()
  await act('all')
  assert.ok(a.render().some((n) => n.text === '项目 · 已选 2 个会话'))
  await act('archive')
  assert.deepEqual(a.writes, [])
  await act('unread')
  assert.equal(a.prefs().flags['local:draft-t'], undefined)
  assert.ok(a.prefs().flags['local:a'].unread)
  row(draftRow).onPress()
  Dialog.ConfirmAsync = async () => false
  await act('delete')
  assert.deepEqual(closed, [])
  Dialog.ConfirmAsync = async () => {
    tabs = [{ ...projectTab, kind: 'session', sessionId: 'new' }]
    Tabs.Changed.Fire()
    return true
  }
  await act('delete')
  assert.deepEqual(closed, [])
  tabs = [projectTab]
  Tabs.Changed.Fire()
  row(draftRow).onPress()
  Dialog.ConfirmAsync = async () => true
  await act('delete')
  assert.deepEqual(closed, ['t'])
  assert.deepEqual(a.writes, [])
  assert.equal(a.prefs().flags['local:draft-t'], undefined)
})

test('Sending a reordered draft preserves its position and pin and removes temporary keys', async () => {
  const a = fixture({
    beforeInit(s) {
      s.Tabs.List = () => [projectTab]
    },
  })
  await a.ready
  const row = () => required(a.render().find((n) => n.key === draftRow))
  const drag = required(row().children.find((n) => n?.onDrag)).onDrag
  drag({ phase: 'down', dy: 0 })
  drag({ phase: 'up', dy: 42 })
  const order = () => a.prefs().orders['local:local:project:p']
  assert.deepEqual(order(), ['local:a'])
  a.services.Menu = { OpenAsync: async () => 'pin' }
  await row().onContextMenu({})
  a.services.Store.Value('preferences').Changed.Fire(a.prefs())
  const { Sessions, Tabs } = a.services
  Sessions.Routed = () => ({ id: 'new', serverId: 'local', projectId: 'p' })
  Sessions.List = () => [Sessions.Routed()]
  Tabs.List = () => [{ ...projectTab, kind: 'session', sessionId: 'new' }]
  Tabs.Changed.Fire()
  assert.deepEqual(order(), ['local:a', 'local:new'])
  assert.equal(a.prefs().flags['local:new'].pin, true)
  assert.equal(a.prefs().flags['local:draft-t'], undefined)
})

test('Window-local draft titles survive store echoes without leaking into another window', async () => {
  const make = (seed: object) =>
    fixture({
      seed,
      beforeInit(s) {
        s.Tabs.List = () => [{ ...projectTab, title: 'Native' }]
        s.Menu = { OpenAsync: async () => 'rename' }
        s.Dialog.PromptAsync = async () => 'First window'
      },
    })
  const first = make({ flags: { 'local:draft-t': { draftTitle: 'Stale' } } })
  await first.ready
  assert.ok(first.render().some((n) => n.text === 'Native'))
  await required(first.render().find((n) => n.key === draftRow)).onContextMenu({})
  first.services.Store.Value('preferences').Changed.Fire(first.prefs())
  assert.ok(first.render().some((n) => n.text === 'First window'))
  const second = make(first.prefs())
  await second.ready
  assert.ok(second.render().some((n) => n.text === 'Native'))
  assert.ok(!second.render().some((n) => n.text === 'First window'))
})

test('Native drafts match Windows roots and worktrees and closing the last draft hides empty projects', async () => {
  const tab = { id: 'one', kind: 'draft', server: 'local', directory: 'd:\\DEMO\\', active: true }
  const tabs = [
    tab,
    { ...tab, id: 'two', directory: 'D:/worktree', active: false },
    { ...tab, id: 'other', server: 'remote' },
    { ...tab, id: 'hidden', directory: 'D:/skip' },
    { ...tab, id: 'chat', directory: 'D:/scratch' },
  ]
  let focused = ''
  const a = fixture({
    cacheMemo: true,
    seed: { hiddenDirectories: ['D:/skip'], config: { projects: { showEmptyProjects: false } } },
    beforeInit(s) {
      s.Tabs.List = () => tabs
      s.Tabs.Focus = (id: string) => {
        focused = id
      }
      s.Server.RequestAsync = async (_: string, path: string) => ({
        ok: true,
        json:
          path === '/api/project' ? [{ id: 'p', canonical: 'D:/demo', sandboxes: ['D:/worktree'] }] : { data: [] },
      })
    },
  })
  await a.ready
  const nodes = a.render()
  assert.deepEqual(
    nodes.filter((n) => n.key?.includes('-draft-')).map((n) => n.key),
    [
      'local:project:p-draft-two',
      'local:project:p-draft-one',
      'recent-draft-two',
      'recent-draft-one',
      'chats-draft-chat',
    ],
  )
  required(nodes.find((n) => n.key === 'local:project:p-draft-two')).onPress()
  assert.equal(focused, 'two')
  tabs.length = 0
  a.services.Tabs.Changed.Fire()
  assert.ok(!a.render().some((n) => n.key === 'local:project:p' || n.key?.includes('-draft-')))
})

test('Plugin drafts reuse native paths and leave one session after sending', async () => {
  const directory = 'd:\\DEMO'
  const a = fixture({
    beforeInit(s) {
      s.Sessions.List = () => [{ id: 'a', serverId: 'local', projectId: 'p', directory }]
      s.Tabs.List = () => []
    },
  })
  await a.ready
  const { Tabs, Sessions } = a.services
  const project = required(a.render().find((n) => n.key === 'local:project:p'))
  required(project.children.find((n) => n?.text === '＋')).onPress()
  assert.deepEqual(a.opened, [{ server: 'local', directory }])
  const draft = { kind: 'draft', id: 't', server: 'local', directory }
  Tabs.List = () => [draft]
  assert.ok(a.render().some((n) => n.key === 'local:project:p-draft-t'))
  Sessions.Routed = () => ({ id: 'new', serverId: 'local', projectId: 'p', directory })
  Sessions.List = () => [Sessions.Routed()]
  Tabs.List = () => [{ ...draft, kind: 'session', sessionId: 'new' }]
  Sessions.RoutedChanged.Fire(Sessions.Routed())
  const nodes = a.render()
  assert.ok(!nodes.some((n) => n.key === 'local:project:p-draft-t'))
  assert.equal(nodes.filter((n) => n.key === 'local:project:p-local:new').length, 1)
})
