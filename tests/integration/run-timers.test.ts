import test from 'node:test'
import assert from 'node:assert/strict'
import { fixture } from '../helpers/fixture.ts'

test('A paused parent retains 00:25 across restarts and resumes without per-second writes', async () => {
    let now = 35000
    const session = { id: 'a', title: '授权测试', serverId: 'local', busy: true, status: 'waiting-permission' }
    let busy = 10000
    async function open(timers: unknown = []) {
        const app = fixture({
            stores: { timers },
            beforeInit(s) {
                s.System.Now = () => now
                s.Sessions.List = () => [session]
                s.Server.RequestAsync = async (_: string, path: string) => ({
                    ok: true,
                    json: path === '/api/project' ? [] : {
                        data: [{ id: 'a', title: session.title, time: { busy } }],
                    },
                })
            },
        })
        await app.ready
        const store = app.services.Store.Value('timers', [])
        const has = (text: string) => app.render().some((n) => n.text === text)
        return { app, store, has }
    }
    const first = await open()
    assert.ok(first.has('00:25'))
    now += 90000
    const second = await open(structuredClone(first.store.Get()))
    assert.ok(second.has('00:25'))
    session.status = 'busy'
    second.app.services.Sessions.Changed.Fire(session)
    assert.ok(second.has('00:25'))
    const saved = second.store.Get()
    now += 4000
    assert.ok(second.has('00:29'))
    assert.equal(second.store.Get(), saved)
    const third = await open(structuredClone(saved))
    assert.ok(third.has('00:29'))
    busy = now + 1000
    now += 6000
    const next = await open(structuredClone(saved))
    assert.ok(next.has('00:05'))
})

test('Restart uses the saved run start while the API still reports the previous idle time', async () => {
    const app = fixture({
        stores: { timers: [{ key: 'local:a', start: 75000, waited: 0 }] },
        beforeInit(s) {
            s.Sessions.List = () => [{ id: 'a', serverId: 'local', busy: true, title: 'Demo' }]
        },
    })
    await app.ready
    assert.ok(app.render().some((n) => n.text === '00:25'))
})
