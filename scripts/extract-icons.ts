import fs from 'node:fs'
import path from 'node:path'
import vm from 'node:vm'
// 仅开发时运行，从已确认的原型提取图案和色板；插件加载时不读 HTML。

const source = fs.readFileSync(path.join(import.meta.dirname, '../docs/session-sidebar.html'), 'utf8')
const part = (a: string, b: string) => source.slice(source.indexOf(a), source.indexOf(b, source.indexOf(a)))
const data = vm.runInNewContext(
    [
        part('const paths=', 'const icon='),
        part('const names=', 'const original='),
        part('const palette=', 'function editIcon'),
        '({patterns:[["首字母 / 纯色",""],...names.map((n,i)=>[n,paths[i+8]])],palette})',
    ].join(';\n'),
    {},
    { timeout: 1000 },
)
fs.writeFileSync(
    path.join(import.meta.dirname, '../gui/icons/art.ts'),
    'export const {patterns,palette}=' + JSON.stringify(data, null, 2) + '\n',
)
