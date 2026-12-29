import { required } from '../helpers/required.ts'
import test from 'node:test'
import assert from 'node:assert/strict'
import fs from 'node:fs'
import path from 'node:path'
import pkg from '../../package.json' with { type: 'json' }

test('The npm GUI export resolves to a manifest with matching ID, version and entry', () => {
  assert.ok(!('private' in pkg) || !pkg.private)
  assert.deepEqual(pkg.files, ['gui'])
  assert.deepEqual(pkg.exports, { './gui-experimental': './gui/plugin.toml' })
  const file = path.resolve(import.meta.dirname, '../..', pkg.exports['./gui-experimental'])
  const manifest = fs.readFileSync(file, 'utf8')
  const value = (key: string) => manifest.match(new RegExp(`^${key}\\s*=\\s*"([^"]+)"`, 'm'))?.[1]
  assert.equal(value('id'), 'session-manager')
  assert.equal(value('name'), 'Session Manager')
  assert.equal(value('contract'), '1.22')
  const sdk = path.resolve(import.meta.dirname, '../../node_modules/opencode-contract-122/gui-experimental')
  const schema = JSON.parse(fs.readFileSync(path.join(sdk, 'plugin.schema.json'), 'utf8'))
  assert.ok(schema.title.includes(`contract ${value('contract')})`))
  assert.match(manifest, /^capabilities\s*=\s*\[\s*"server-write"\s*\]\s*$/m)
  assert.equal(value('homepage'), pkg.repository.url.replace(/^git\+|\.git$/g, ''))
  assert.equal(value('version'), pkg.version)
  assert.equal(value('entry'), 'init.ts')
  assert.ok(fs.statSync(path.join(path.dirname(file), required(value('entry')))).isFile())
})
