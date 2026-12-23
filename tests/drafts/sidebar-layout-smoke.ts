import assert from 'node:assert/strict'
import { replay, type Event } from '../helpers/desktop.ts'
const play = replay()
function run(scene: string, size: string, events: Event[] = []) {
    const nodes = play(scene, events, size)
    return (key: string) => nodes.find((n) => n.key === key)?.rect
}
for (const size of ['1440x900', '1060x650', '1280x720', '1920x1080', '900x540']) {
    const manual = run('sidebar-manual', size),
        recent = run('sidebar-recent-pinned', size)
    const actions = recent('pg-quick-actions')
    assert.ok(actions, '最近模式补齐快捷入口')
    assert.equal(actions[1], manual('sidebar-actions')[1], '快捷入口对齐')
    assert.ok(recent('nav-sessions-actions')[1] >= Number(size.split('x')[1]))
    assert.equal(recent('sidebar-toolbar')[1], manual('sidebar-toolbar')[1], '搜索框对齐')
    assert.equal(recent('nav-sessions-panes')[3], 0)
    assert.equal(manual('sidebar-list')[3], 0)
    assert.equal(recent('sidebar-resize')[1], manual('sidebar-resize')[1])
    const [x, y, w] = recent('sidebar-resize')
    const split = run(
        'sidebar-recent-pinned',
        size,
        ['move', 'down', 'move', 'move', 'up'].map((type, i) => ({
            type,
            t: 0.4 + i * 0.2,
            x: x + w / 2,
            y: y + 6 - Math.max(0, i - 1) * 40,
        })),
    )
    assert.equal(split('pg-quick-actions'), undefined)
    assert.ok(split('nav-sessions-panes')[3] > 0)
}
console.log('sidebar layout OK')
