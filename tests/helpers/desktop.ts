import assert from 'node:assert/strict'
import { spawnSync } from 'node:child_process'
import fs from 'node:fs'
import os from 'node:os'
import path from 'node:path'

export interface Element {
    key: string
    text: string
    path: string
    label: string
    fill?: string
    focused?: boolean
    focusVisible?: boolean
    rect: [number, number, number, number]
}
export type Event = { t: number; type: string; [key: string]: unknown }

// Isolate each replay from installed plugins, trust dialogs and
// user preferences. Allow an installed build as the default while
// preserving explicit paths for TSX fixtures.
export function replay(plugin = process.env.PROJECT_GROUPS_GUI || path.resolve(import.meta.dirname, '../../gui')) {
    const exe =
        process.env.OPENCODE_DESKTOP ||
        path.join(process.env.LOCALAPPDATA ?? '', 'Programs/@opencode-aidesktop/opencode-desktop.exe')
    const folder = fs.mkdtempSync(path.join(os.tmpdir(), 'pg-replay-'))
    const script = path.join(folder, 'events.json')
    const tree = path.join(folder, 'tree.json')
    const env = { ...process.env, HOME: folder, USERPROFILE: folder, APPDATA: folder, XDG_CONFIG_HOME: folder }
    process.once('exit', () => fs.rmSync(folder, { recursive: true, force: true }))
    return (scene: string, events: Event[] = [], size = '1440x900', at = 1.9): Element[] => {
        fs.rmSync(tree, { force: true })
        fs.writeFileSync(script, JSON.stringify(events))
        const result = spawnSync(
            exe,
            [
                '--scene',
                scene,
                '--plugin-dir',
                plugin,
                '--script',
                script,
                '--size',
                size,
                '--tree',
                tree,
                '--at',
                String(at),
            ],
            { encoding: 'utf8', timeout: 20000, env },
        )
        if (result.error) throw result.error
        const log = result.stdout + result.stderr
        assert.equal(result.status, 0, log)
        assert.doesNotMatch(log, /plugin session-manager:.*Error/i)
        return JSON.parse(fs.readFileSync(tree, 'utf8')).elements
    }
}

export function click(nodes: Element[], find: (node: Element) => unknown, at = 0.5) {
    const node = nodes.find(find)
    assert.ok(node, String(find))
    const [x, y, w, h] = node.rect
    return { t: at, type: 'click', x: x + w / 2, y: y + h / 2 }
}
