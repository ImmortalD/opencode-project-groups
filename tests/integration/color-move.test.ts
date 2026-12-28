import { required } from '../helpers/required.ts'
import type { App } from '../helpers/fixture.ts'
import test from 'node:test'
import assert from 'node:assert/strict'
import { fixture } from '../helpers/fixture.ts'
test('Palette, hue, RGB and HEX stay in sync and cancellation discards edits', async () => {
    const a = fixture()
    await a.ready
    const page = (key: string) => a.render('groups').find((x) => x.key === key)
    const get = (key: string) => a.dialog().find((x) => x.key === key)
    required(page('section-3')).onPress()
    required(page('color-projects-headerSummary-running')).onPress()
    required(get('picker-hue')).onDrag({ phase: 'down', fx: 1 / 3 })
    required(get('picker-sv')).onDrag({ phase: 'down', fx: 1, fy: 0 })
    assert.equal(required(get('picker-hex')).editor.Text(), '0000ff')
    required(get('picker-r')).editor.SetText('255')
    assert.equal(required(get('picker-hex')).editor.Text(), 'ff00ff')
    required(get('picker-g')).editor.SetText('256')
    assert.ok(required(get('picker-save')).disabled)
    const hex = required(get('picker-hex')).editor
    hex.SetText('12345')
    assert.ok(required(get('picker-save')).disabled)
    hex.SetText('123456')
    assert.equal(required(get('picker-g')).editor.Text(), '52')
    required(get('picker-save')).onPress()
    assert.equal(a.prefs().config.projects.headerSummaryDotColors.running, '#123456')
    assert.equal(a.prefs().config.projects.projectSummaryDotColors.running, '#34c759')
    required(page('color-projects-headerSummary-unread')).onPress()
    required(get('picker-dropper')).onPress()
    required(get('sample-#123456')).onPress()
    assert.equal(hex.Text(), '123456')
    assert.equal(required(get('picker-b')).editor.Text(), '86')
    assert.equal(get('sample-#123456'), undefined)
    required(get('picker-hex')).editor.SetText('#ffffff')
    assert.equal(hex.Text(), 'ffffff')
    a.dismiss()
    assert.equal(a.prefs().config.projects.headerSummaryDotColors.unread, '#218732')
})
async function setup(confirmed = true, success = true, flags: Record<string, object> = {}) {
    const a = fixture({
        seed: { flags, config: { projects: { sort: 4, showEmptyProjects: true } } },
        beforeInit: (s) => {
            const api = s.Server.RequestAsync
            s.Dialog.ConfirmAsync = async () => confirmed
            s.Server.RequestAsync = async (m: string, p: string, b: unknown, o: unknown) => {
                const r = await api(m, p, b, o)
                if (p === '/api/project') r.json.push({ id: 'q', canonical: 'D:/target' })
                if (m === 'GET' && p.startsWith('/api/session?')) r.json.data[1].projectID = 'p'
                if (m === 'POST') return { ok: success }
                return r
            }
        },
    })
    await a.ready
    return a
}
async function drag(a: App, dy: number) {
    const row = required(a.render().find((x) => x.key === 'local:project:p-local:a'))
    const fn = row.children[0]?.onDrag
    assert.equal(typeof fn, 'function')
    for (const phase of ['down', 'move', 'up']) fn({ phase, dy: phase === 'down' ? 0 : dy })
    await a.flush()
}
test('Dragging a time-sorted session saves a manual order', async () => {
    const a = await setup()
    await drag(a, 42)
    assert.equal(a.prefs().config.projects.sort, 4)
    assert.deepEqual(a.prefs().orders['local:local:project:p'], ['local:b', 'local:a'])
    assert.equal(a.writes.length, 0)
})
test('Project moves respect pins and clear only project priorities when crossing ranks', async () => {
    const pinned = await setup(true, true, { 'local:a': { pin: true } })
    await drag(pinned, 42)
    assert.equal(pinned.prefs().orders, undefined)
    assert.equal(pinned.writes.length, 0)

    const unread = await setup(true, true, { 'local:a': { unread: true } })
    await drag(unread, 42)
    const prefs = unread.prefs()
    assert.deepEqual(prefs.config.projects.priority, [])
    assert.deepEqual(prefs.config.recent.priority, ['running', 'unread', 'input'])
    assert.deepEqual(prefs.orders['local:local:project:p'], ['local:b', 'local:a'])
    assert.equal(unread.writes.length, 0)
})
test('Edge dragging requests scrolling and cancellation discards the move', async () => {
    const a = await setup()
    a.setBounds('sidebarContent', { x: 11, y: 48, width: 238, height: 431 })
    const row = required(a.render().find((x) => x.key === 'local:project:p-local:a'))
    const fn = row.children[0]?.onDrag
    assert.ok(fn)
    fn({ phase: 'down', dy: 0 })
    fn({ phase: 'move', dy: 200 })
    await a.tick()
    assert.ok(required(a.render().find((n) => n.key === 'sidebar-scroll')).scrollToIndex > 0)
    fn({ phase: 'up', dy: 200, cancelled: true })
    assert.equal(a.writes.length, 0)
})
test('Cross-project drops use native move and preserve order on failure or cancellation', async () => {
    for (const [confirm, ok] of [
        [false, true],
        [true, false],
        [true, true],
    ]) {
        const a = await setup(confirm, ok)
        await drag(a, 82)
        assert.equal(a.writes.length, confirm ? 1 : 0)
        if (confirm)
            assert.deepEqual(a.writes[0], [
                'POST',
                '/api/session/a/move',
                { directory: 'D:/target' },
                { server: 'local' },
            ])
        if (confirm && ok) assert.deepEqual(a.prefs().orders['local:local:project:q'], ['local:a'])
        else assert.equal(a.prefs().orders, undefined)
    }
})
