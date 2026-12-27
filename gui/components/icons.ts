import type { Preferences, ProjectRow } from '../types/types'
import { patterns, palette, projectColors } from '../icons/art'
import { valid, luminance } from '../core/color'
import { ICON_RULE } from '../constants/options'
import { BADGE } from '../constants/metrics'

export const showInitial = (rule: number, initials: boolean) =>
    rule === ICON_RULE.SHOW || (rule === ICON_RULE.INHERIT && initials)
function style(p: Preferences, project: Pick<ProjectRow, 'key' | 'name'>) {
    const value = p.icons[project.key] || {}
    // 同长度的项目也能分配不同的颜色，排序和重命名不影响默认色。
    let index = 0
    for (let i = 0; i < project.key.length; i++)
        index = (index * 31 + project.key.charCodeAt(i)) % projectColors.length
    return { shape: 0, color: projectColors[index], rule: ICON_RULE.INHERIT, ...value }
}
function badge(
    ui: typeof import('@opencode/ui'),
    p: Preferences,
    project: Pick<ProjectRow, 'key' | 'name'>,
    value = style(p, project),
) {
    const { shape, color, rule } = value
    const show = showInitial(rule, p.initials)
    const hex = valid(color) ? color : projectColors[0]
    const l = luminance(hex)
    const preset = projectColors.some((c) => c === hex.toLowerCase())
    const ink = ui.hex(l > 0.18 && !preset ? '#111111' : '#ffffff')
    const d = patterns[shape]?.[1]
    return ui.box({ w: BADGE.SIZE, h: BADGE.SIZE, radius: BADGE.RADIUS, center: true, fill: ui.hex(hex) }, [
        d
            ? ui.canvas({
                  w: BADGE.PATTERN,
                  h: BADGE.PATTERN,
                  viewBox: [24, 24],
                  shapes: [{ kind: 'path', d, stroke: ink, strokeWidth: 1.8 }],
              })
            : ui.text(show ? Array.from(project.name)[0].toUpperCase() : '', {
                  color: ink,
                  size: BADGE.INITIAL,
                  weight: 'bold',
              }),
    ])
}
export { patterns, palette, valid, style, badge }
