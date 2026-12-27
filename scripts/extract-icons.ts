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
        '({patterns:[["首字母 / 纯色",""],...names.map((n,i)=>[n,paths[i+8]])],palette,projectColors})',
    ].join(';\n'),
    {},
    { timeout: 1000 },
)
const zh = JSON.parse(fs.readFileSync(path.join(import.meta.dirname, '../gui/locales/zh.json'), 'utf8'))
const keys = new Map(Object.entries(zh).filter(([key]) => key.startsWith('pattern.')).map(([key, name]) => [name, key]))
for (const pattern of data.patterns) {
    const key = keys.get(pattern[0])
    if (!key) throw new Error(`缺少图案翻译键：${pattern[0]}`)
    pattern[0] = key
}
fs.writeFileSync(
    path.join(import.meta.dirname, '../gui/icons/art.ts'),
    'export const {patterns,palette,projectColors}=' + JSON.stringify(data, null, 2) + ' as const\n',
)
