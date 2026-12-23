import test from 'node:test'
import assert from 'node:assert/strict'
import fs from 'node:fs'
import path from 'node:path'
import os from 'node:os'
import { createLoader } from '../helpers/loader.ts'
test('每个窗口独享模块缓存，TSX 子组件可读取 TS 模块', (t) => {
    const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'pg-loader-'))
    t.after(() => fs.rmSync(dir, { recursive: true, force: true }))
    fs.writeFileSync(path.join(dir, 'state.ts'), 'export const state: {n:number} = {n:0}')
    fs.writeFileSync(
        path.join(dir, 'view.tsx'),
        `import {state} from './state'
    const Count=()=> <text>{++state.n}</text>
    export default ()=> <row><Count/></row>`,
    )

    const make = () =>
        createLoader(dir, { '@opencode/ui': { text: String, row: (_: object, children: unknown[]) => children } })
    const a = make(),
        b = make()
    assert.notEqual(a('./state'), b('./state'))
    assert.deepEqual(a('./view').default(), ['1'])
    assert.deepEqual(a('./view').default(), ['2'])
    assert.deepEqual(b('./view').default(), ['1'])
})
