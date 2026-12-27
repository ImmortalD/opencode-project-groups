import ui from '@opencode/ui'
import { tr } from '../i18n/index'
import type { Host, Row, Config } from '../types/types'
import { button, weak } from '../components/controls'
import { rowInfo } from '../components/display'
import type { actions } from '../services/actions'
function pinIcon(pinned?: boolean, size = 15) {
  const ink = pinned ? 'text-interactive' : 'text-weak'
  return (
    <canvas
      w={size}
      h={size}
      viewBox={[24, 24]}
      shapes={[
        {
          kind: 'path',
          d: 'M14 3 L21 10 L18 11 L14 15 L14 19 L5 10 L9 10 L13 6 Z',
          stroke: ink,
          strokeWidth: 1.7,
          fill: pinned ? ink : undefined,
        },
        { kind: 'path', d: 'M9.5 14.5 L3 21', stroke: ink, strokeWidth: 1.8 },
      ]}
    />
  )
}

export function sessionContent(
  host: Host,
  ops: ReturnType<typeof actions>,
  x: Row,
  title: string,
  projectName: string,
  key: string,
  cfg: Config,
  now: number,
  searching: boolean,
  batch: boolean,
  animateRunning: boolean,
) {
  const offset = (ms: number) => host.svc('System').UtcOffset(ms)
  const { info, time, icons } = rowInfo(x, key, cfg, now, offset, animateRunning)
  const text: UiTextProps = {
    truncate: true,
    grow: 1,
    shrink: true,
    weight: x.unread ? 'semibold' : 'regular',
  }
  const match = x.match
  const dates = [x.created, x.updated].map((ms) => (ms ? host.svc('I18n').Date(ms, 'dateTime') : '—'))

  return {
    help: [
      projectName, title, x.directory,
      tr('time.createdTooltip', { date: dates[0] }),
      tr('time.updatedTooltip', { date: dates[1] }),
    ].join('\n'),
    children: [
      <col grow={1} shrink={true} gap={2}>
        <row align="center" gap={4}>
          {icons}
          {x.pin ? pinIcon(true, 13) : null}
          {match
            ? ui.rich(
                [
                  title.slice(0, match[0]),
                  { text: title.slice(match[0], match[1]), bold: true, color: 'text-interactive' },
                  title.slice(match[1]),
                ],
                text,
              )
            : ui.text(title, text)}
          {searching ? (
            <text size={11} color="text-weak" truncate={true} maxW={74}>
              {projectName}
            </text>
          ) : null}
          {time}
        </row>
        {info ? weak(info) : null}
      </col>,
      batch ? null : (
        <row revealOnHover={true}>
          <frame
            w={20}
            h={22}
            center={true}
            role="button"
            focusable={true}
            radius={5}
            hover="surface-2"
            label={x.pin ? tr('session.unpin') : tr('session.pin')}
            help={x.pin ? tr('session.unpin') : tr('session.pin')}
            cursor="pointer"
            onPress={() => ops.flag(x.key, { pin: !x.pin })}
          >
            {pinIcon(x.pin)}
          </frame>
          {button('×', () => ops.flag(x.key, { hidden: true, idle: x.idle || 0 }), {
            help: tr('session.hideUntilReply'),
            w: 20,
          })}
        </row>
      ),
    ],
  }
}
