import { click, replay } from '../tests/helpers/desktop.ts'
import initial from '../tests/fixtures/settings-click.json' with { type: 'json' }

// Sample transitions while expanding settings. Check intermediate
// frames for duplicate nodes, repeated text and overlapping text bounds.
const run = replay()
const target = click(run('settings', initial), (n) => n.key === 'section-4')
for (const at of [0.51, 0.54, 0.56, 0.58, 0.6, 0.62, 0.66, 0.7, 0.72, 0.8, 0.85, 1.3]) {
    const nodes = run('settings', [...initial, target], undefined, at)
    const keys = new Set<string>()
    const lines = new Map<string, number>()
    const visible = nodes.filter((n) => n.text?.trim() && n.rect[2] > 0 && n.rect[3] > 0)
    for (const { key } of nodes) {
        if (key && keys.has(key)) console.log(at, 'duplicate key', key)
        if (key) keys.add(key)
    }
    for (const [i, { text, rect: a }] of visible.entries()) {
        const top = lines.get(text)
        if (top !== undefined && Math.abs(top - a[1]) > 4) console.log(at, 'repeated text', text)
        lines.set(text, a[1])
        for (const { text: other, rect: b } of visible.slice(i + 1)) {
            const x = Math.min(a[0] + a[2], b[0] + b[2]) - Math.max(a[0], b[0])
            const y = Math.min(a[1] + a[3], b[1] + b[3]) - Math.max(a[1], b[1])
            if (x > 2 && y > 2) console.log(at, 'overlap', text, other)
        }
    }
}
