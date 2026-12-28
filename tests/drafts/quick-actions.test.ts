import test from 'node:test'
import assert from 'node:assert/strict'
import { fixture } from '../helpers/fixture.ts'
test('Slow startup keeps the measuring area until the first valid reading', async () => {
    const a = fixture({
        beforeInit: (s) => {
            s.Commands = { Run: () => true }
        },
    })
    await a.ready
    a.render('window.overlay', { width: 1440, height: 900 })
    a.render('sidebar.footer')
    await a.tick()
    const probe = a.render('sidebar.footer')[0]
    assert.ok(probe)
    probe.onVisibleRows({ first: 0, last: 28 })
    await a.tick()
    assert.ok(a.render().some((n) => n.key === 'pg-quick-actions'))
    assert.equal(a.render('sidebar.footer').length, 0)
})
for (const last of [0, 34])
    test('Sidebar shortcuts adapt to the available space: ' + last, async () => {
        const ran: string[] = []
        const a = fixture({
            cacheMemo: true,
            beforeInit: (s) => {
                delete s.Layout.Bounds
                s.Commands = { Run: (id: string) => ran.push(id), Keybind: (id: string) => id }
            },
        })
        await a.ready
        a.render('window.overlay', { width: 1440, height: 900 })
        await a.tick()
        a.render()
        assert.ok(a.slots['sidebar.footer'])
        const probe = a.render('sidebar.footer')[0]
        assert.equal(probe.scrollY, false)
        probe.onVisibleRows({ first: 0, last: 34 - last })
        probe.onVisibleRows({ first: 0, last })
        await a.tick()
        assert.equal(a.render('sidebar.footer').length, 0)
        const buttons = a.render().filter((n) => n.key?.startsWith('pg-command-'))
        buttons.forEach((b) => b.onPress())
        assert.deepEqual(ran, last ? ['session.new', 'home', 'sessions', 'automations.open'] : [])
    })
