import type { Preferences, ProjectRow } from '../types/types'
import { patterns, palette, projectColors } from '../icons/art'
import { valid, luminance } from '../core/color'
import { ICON_RULE } from '../constants/options'
import { BADGE } from '../constants/metrics'

// An explicit project rule takes precedence over the global
// initials switch. Inherited badges follow later global changes.
export const showInitial = (rule: number, initials: boolean) =>
    rule === ICON_RULE.SHOW || (rule === ICON_RULE.INHERIT && initials)
function style(p: Preferences, project: Pick<ProjectRow, 'key' | 'name'>) {
    const value = p.icons[project.key] || {}
    // Use the stable project key so equally long names can receive
    // different colors and renaming or sorting leaves the default unchanged.
    let index = 0
    for (let i = 0; i < project.key.length; i++)
        index = (index * 31 + project.key.charCodeAt(i)) % projectColors.length
    return { shape: 0, color: projectColors[index], rule: ICON_RULE.INHERIT, ...value }
}

// The optional style lets the editor preview changes without
// writing preferences. The sidebar resolves the saved style by default.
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
    // Preset colors use white artwork. For arbitrary light backgrounds,
    // switch to dark ink to keep the badge readable.
    const preset = projectColors.some((c) => c === hex.toLowerCase())
    const ink = ui.hex(l > 0.18 && !preset ? '#111111' : '#ffffff')
    // A pattern replaces the initial entirely. An empty path falls back
    // to the text or solid badge selected by the visibility rule.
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
