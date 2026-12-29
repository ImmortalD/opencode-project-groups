import ui from '@opencode/ui'
import { tr } from '../i18n/index'
import type { Host, Row, Config } from '../types/types'
import { button, pinIcon, weak } from '../components/controls'
import { indicator, rowInfo } from '../components/display'
import { STATUS } from '../constants/groups'
import type { actions } from '../services/actions'

// Construct the title, metadata and hover actions separately from
// row gestures. This lets batch mode reuse the content without
// exposing conflicting single-session actions.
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
  // Use the host's offset for the timestamp being formatted. The
  // compact row and full tooltip can then reflect the same local date.
  const offset = (ms: number) => host.svc('System').UtcOffset(ms)
  const { info, time, icons } = rowInfo(x, key, cfg, now, offset, animateRunning)
  const text: UiTextProps = {
    truncate: true,
    grow: 1,
    shrink: true,
    weight: x.unread ? 'semibold' : 'regular',
  }
  // Search offsets refer to the original title. Slice it only for
  // rich text and keep the full untruncated title available in the tooltip.
  const match = x.match
  const dates = [x.created, x.updated].map((ms) => (ms ? host.svc('I18n').Date(ms, 'dateTime') : '—'))

  // Empty drafts get a neutral pencil. Once content exists, the
  // configured typing indicator takes its place and the draft label
  // occupies the duration slot.
  return {
    help: [
      projectName,
      title,
      x.directory,
      tr('time.createdTooltip', { date: dates[0] }),
      tr('time.updatedTooltip', { date: dates[1] }),
    ].join('\n'),
    children: [
      <col grow={1} shrink={true} gap={2}>
        <row align="center" gap={4}>
          {x.draftTab && !x.input ? indicator(STATUS.INPUT, 'text-weak') : null}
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
          {x.draftTab ? weak(tr('session.draft')) : time}
        </row>
        {info ? weak(info) : null}
      </col>,
      // Keep single-row actions out of batch mode. Closing a draft
      // needs confirmation, while hiding a saved session lasts only
      // until a newer reply arrives.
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
          {button(
            '×',
            () => (x.draftTab ? ops.closeDraft(x) : ops.flag(x.key, { hidden: true, idle: x.idle || 0 })),
            {
              help: tr(x.draftTab ? 'tab.close' : 'session.hideUntilReply'),
              w: 20,
            },
          )}
        </row>
      ),
    ],
  }
}
