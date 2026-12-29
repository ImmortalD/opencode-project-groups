import { LIMITS, NAV_LENGTH, NAV_GAP, PREVIEW, option } from '../constants/options'
import { RAIL_SCALES } from '../navigation/constants'
import { tr } from '../i18n/index'
import { check } from '../components/controls'
import { setting, card, segments, type numericInputs } from '../components/forms'
import type { Preferences, Store } from '../types/types'
import type { picker } from '../components/color'
import { colorButton } from './summary-settings'

// Edit navigation separately from group preferences. The rail and
// its preview consume the same length, spacing and hover options.
export function navigationSettings(
  nodes: UiNode[],
  p: Preferences,
  set: Store['set'],
  spinner: ReturnType<typeof numericInputs>['spinner'],
  colors: ReturnType<typeof picker>,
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
              spinner(
                'nav-distance',
                tr('nav.offsetLabel'),
                'px',
                n.distance,
                LIMITS.distance.min,
                LIMITS.distance.max,
                (distance) => save({ distance }),
              ),
            ),
            setting(
              tr('nav.length'),
              tr('nav.lengthHint'),
              segments(
                tr('nav.length'),
                [
                  [NAV_LENGTH.SHORT, tr('nav.short')],
                  [NAV_LENGTH.STANDARD, tr('nav.standard')],
                  [NAV_LENGTH.LONG, tr('nav.long')],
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
                  [NAV_GAP.COMPACT, tr('nav.compact')],
                  [NAV_GAP.STANDARD, tr('nav.standard')],
                  [NAV_GAP.RELAXED, tr('nav.relaxed')],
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
                  [PREVIEW.ANSWER, tr('nav.qa')],
                  [PREVIEW.QUESTION, tr('nav.questions')],
                  [PREVIEW.OFF, tr('action.close')],
                ],
                n.preview,
                (v) => save({ preview: option(PREVIEW, v, PREVIEW.ANSWER) }),
              ),
            ),
            setting(
              tr('nav.mini'),
              tr('nav.miniHint'),
              check(tr('nav.showMini'), n.minimized, (minimized) => save({ minimized })),
            ),
            setting(
              tr('nav.total'),
              tr('nav.totalHint'),
              check(tr('nav.showTotal'), n.total, (total) => save({ total })),
            ),
            setting(
              tr('nav.numbers'),
              tr('nav.numbersHint'),
              check(tr('nav.showNumbers'), n.numbers, (numbers) => save({ numbers })),
            ),
            ...(n.numbers
              ? [
                  setting(
                    tr('nav.numberColor'),
                    null,
                    colorButton('nav-number', n.numberColor, () =>
                      colors.open(n.numberColor, (numberColor) => save({ numberColor })),
                    ),
                  ),
                ]
              : []),
          ]
        : []),
    ]),
  )
  // Retain the chosen geometry while navigation is disabled so the
  // next enable restores the previous layout.
  if (!n.show) return
  // Scale positive offsets by half in the compact preview. The live
  // rail uses the original distance in logical pixels.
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
          {[2, 1, 0, 1, 2].map((distance) => (
            <box
              w={n.length * RAIL_SCALES[distance]}
              h={3}
              radius={2}
              fill={distance === 0 ? 'text-strong' : 'text-weaker'}
            />
          ))}
        </col>
      </row>
      <text size={11} color="text-weak" wrap={true}>
        {tr('nav.jumpHint')}
      </text>
    </col>,
  )
}
