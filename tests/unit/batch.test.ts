import test from 'node:test'
import assert from 'node:assert/strict'
import { load } from '../helpers/loader.ts'
const { execute } = load('./core/batch')
const scope = { server: 'local', keys: ['a', 'b'] }
test('Switching servers after the first write stops subsequent requests', async () => {
    const writes: string[] = []
    const result = await execute(scope, scope.keys, 'archive', {
        current: () => (writes.length ? 'remote' : 'local'),
        confirm: async () => true,
        apply: async (key: string) => {
            writes.push(key)
            return true
        },
    })
    assert.deepEqual(writes, ['a'])
    assert.deepEqual(result.failed, ['b'])
})
test('Cancellation and server changes during confirmation prevent all writes', async () => {
    let server = 'local'
    const writes: string[] = []
    const host = { current: () => server, confirm: async () => false, apply: (k: string) => writes.push(k) }
    await execute(scope, ['a'], 'delete', host)
    host.confirm = async () => {
        server = 'remote'
        return true
    }
    await execute(scope, ['a'], 'archive', host)
    assert.equal(writes.length, 0)
})
test('Batch execution scopes and deduplicates targets and leaves only failures selected', async () => {
    const writes: string[] = []
    const result = await execute(scope, ['a', 'a', 'b', 'c'], 'archive', {
        current: () => 'local',
        confirm: async () => true,
        apply: async (k: string) => {
            writes.push(k)
            return k !== 'b'
        },
    })
    assert.deepEqual(writes, ['a', 'b'])
    assert.deepEqual(result.failed, ['b'])
    assert.deepEqual(result.succeeded, ['a'])
})
test('Confirmation excludes targets that left the current scope', async () => {
    const writes: string[] = []
    let active = ['a', 'b']
    const result = await execute(scope, ['a', 'b'], 'delete', {
        current: () => 'local',
        confirm: async () => {
            active = ['b']
            return true
        },
        recheck: () => active,
        apply: async (k: string) => {
            writes.push(k)
            return true
        },
    })
    assert.deepEqual(writes, ['b'])
    assert.deepEqual(result.succeeded, ['b'])
})
