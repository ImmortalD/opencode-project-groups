import { tr } from '../i18n/index'
import { check } from '../components/controls'
import { setting, card, segments, type numericInputs } from '../components/forms'
import type { Preferences, Store } from '../types/types'
export function navigationSettings(
  nodes: UiNode[],
  p: Preferences,
  set: Store['set'],
  spinner: ReturnType<typeof numericInputs>['spinner'],
) {
  const n = p.nav,
    save = (patch: Partial<Preferences['nav']>) => set({ nav: { ...n, ...patch } })
  nodes.push(
    card([
      setting(
        tr('settings.navigation'),
        tr('nav.description'),
        check(tr('nav.show'), n.show, (show) => save({ show })),
      ),
      ...(n.show
        ? [
            setting(
              tr('nav.offset'),
              tr('nav.offsetHint'),
              spinner('nav-distance', tr('nav.offsetLabel'), 'px', n.distance, -500, 999, (distance) =>
                save({ distance }),
              ),
            ),
            setting(
              tr('nav.length'),
              tr('nav.lengthHint'),
              segments(
                tr('nav.length'),
                [
                  [12, tr('nav.short')],
                  [17, tr('nav.standard')],
                  [22, tr('nav.long')],
                ],
                n.length,
                (v) => save({ length: +v }),
              ),
            ),
            setting(
              tr('nav.spacing'),
              tr('nav.spacingHint'),
              segments(
                tr('nav.spacing'),
                [
                  [7, tr('nav.compact')],
                  [10, tr('nav.standard')],
                  [14, tr('nav.relaxed')],
                ],
                n.gap,
                (v) => save({ gap: +v }),
              ),
            ),
            setting(
              tr('nav.hover'),
              tr('nav.hoverHint'),
              segments(
                tr('nav.hover'),
                [
                  ['qa', tr('nav.qa')],
                  ['q', tr('nav.questions')],
                  ['off', tr('action.close')],
                ],
                n.preview,
                (v) => save({ preview: v }),
              ),
            ),
          ]
        : []),
    ]),
  )
  if (!n.show) return
  // 设置预览以半尺寸显示正间距，实际导航仍按原始 px 值定位。
  const previewGap = Math.max(0, Math.round(n.distance * 0.5))
  nodes.push(
    <col w="full" gap={10} fill="surface-1" border="border-weak" borderWidth={1} radius={10} px={14} py={12}>
      <row w="full" align="center" gap={8}>
        <text size={12} weight="medium" color="text-base" grow={1}>
          {tr('nav.preview')}
        </text>
        <text key="nav-preview-distance" size={11} color="text-weak" shrink={false}>
          {n.distance + ' px'}
        </text>
      </row>
      <row key="nav-preview" w="full" h={96} align="center" fill="surface-2" radius={8} px={16} py={10}>
        <col
          w={84}
          h={68}
          gap={5}
          fill="surface-1"
          border="border-weak"
          borderWidth={1}
          radius={6}
          px={10}
          py={9}
          shrink={false}
        >
          <box w={42} h={4} radius={2} fill="text-weaker" />
          <box w={30} h={4} radius={2} fill="text-weaker" />
          <box w={36} h={4} radius={2} fill="text-weaker" />
          <text size={10} color="text-weak">
            {tr('nav.chat')}
          </text>
        </col>
        <box key="nav-preview-gap" w={previewGap} h={1} shrink={false} />
        <col
          gap={n.gap}
          align="start"
          shrink={false}
          {...(n.distance < 0 ? { pin: { left: Math.max(16, 100 + Math.round(n.distance * 0.5)), top: 20 } } : {})}
        >
          {[1.4, 1.85, 2.6, 1.85, 1.4].map((m) => (
            <box w={n.length * m} h={3} radius={2} fill={m === 2.6 ? 'text-strong' : 'text-weaker'} />
          ))}
        </col>
      </row>
      <text size={11} color="text-weak" wrap={true}>
        {tr('nav.jumpHint')}
      </text>
    </col>,
  )
}
