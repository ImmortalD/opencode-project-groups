import { required } from '../helpers/required.ts'

import assert from 'node:assert/strict'
import test from 'node:test'
import fs from 'node:fs'
import os from 'node:os'
import path from 'node:path'
import { replay } from '../helpers/desktop.ts'
test('Desktop lays out TSX children and handles clicks', (t) => {
    const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'pg-tsx-'))
    t.after(() => fs.rmSync(dir, { recursive: true, force: true }))
    const run = replay(dir).bind(null, 'sidebar-sections-ends')

    fs.writeFileSync(
        path.join(dir, 'plugin.toml'),
        'id="pg-tsx-check"\nname="TSX"\nversion="0.1.0"\ncontract="1.22"\nentry="init.ts"',
    )
    fs.writeFileSync(
        path.join(dir, 'init.ts'),
        `import plugin from '@opencode/plugin'
    import {Panel} from './panel'
    export default plugin.defineWindow(ctx=>{
      const change=ctx.CreateSignal()
      let n=0
      ctx.AddSlot({id:'tsx-test',at:'sidebar.section',render:()=>{
        change.Version()
        return Panel(n,()=>{n++;change.Fire()})
      }})
    })`,
    )
    fs.writeFileSync(
        path.join(dir, 'panel.tsx'),
        `const Count=({n}:{n:number})=><text>{'count:'+n}</text>
    export const Panel=(n:number,press:()=>void)=><col><frame key="increment" w={100} h={26} onPress={press}><text>increment</text></frame><Count n={n}/></col>`,
    )
    const before = run([])
    const [x, y, w, h] = required(before.find((n) => n.key === 'increment')).rect
    assert.ok(required(before.find((n) => n.text === 'count:0')).rect[1] >= y + h)
    assert.equal(
        run([{ type: 'click', t: 0.6, x: x + w / 2, y: y + h / 2 }]).find((n) => n.text?.startsWith('count:'))
            ?.text,
        'count:1',
    )
    console.log('Desktop TSX layout, component and click OK')
})
