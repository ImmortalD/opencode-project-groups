import { required } from '../helpers/required.ts'
import test from 'node:test'
import assert from 'node:assert/strict'
import fs from 'node:fs'
import path from 'node:path'
import pkg from '../../package.json' with { type: 'json' }

test('npm GUI 导出指向现有清单，插件 ID、版本和入口一致', () => {
    assert.ok(!('private' in pkg) || !pkg.private)
    assert.deepEqual(pkg.files, ['gui'])
    assert.deepEqual(pkg.exports, { './gui-experimental': './gui/plugin.toml' })
    const file = path.resolve(import.meta.dirname, '../..', pkg.exports['./gui-experimental'])
    const manifest = fs.readFileSync(file, 'utf8')
    const value = (key: string) => manifest.match(new RegExp(`^${key}\\s*=\\s*"([^"]+)"`, 'm'))?.[1]
    assert.equal(value('id'), 'project-groups')
    assert.equal(value('version'), pkg.version)
    assert.equal(value('entry'), 'init.ts')
    assert.ok(fs.statSync(path.join(path.dirname(file), required(value('entry')))).isFile())
})
