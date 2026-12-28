import { tr } from '../i18n/index'
import type { Host } from '../types/types'
import ui from '@opencode/ui'
import { valid, clamp, encode, decode, rgb } from '../core/color'
import { button, weak } from './controls'

// One picker coordinates the color plane, hue slider and text
// editors. The same controls can edit either a summary color or a
// pending project badge.
function picker(ctx: WindowContext, host: Host, changed: ScriptSignal, usedColors: () => string[]) {
  const hex = ctx.CreateEditor(),
    channels = ['r', 'g', 'b'].map(() => ctx.CreateEditor())
  const values = () => channels.map((e) => e.Text())
  const validChannel = (x: string) => /^\d{1,3}$/.test(x) && +x <= 255
  const value = () => '#' + hex.Text()
  // Save requires all four fields to be complete. During partial
  // entry the preview may still show the last valid color.
  const ready = () => valid(value()) && values().every(validChannel)
  let h = 0,
    s = 0,
    v = 0,
    syncing = false,
    samples: string[] = [],
    save: ((color: string) => void) | null

  // Programmatic editor changes can fire their own change events.
  // Guard the entire update and leave the originating editor alone to
  // preserve its caret and partial text.
  function sync(color: string | null, source?: 'drag' | 'rgb' | 'hex') {
    if (syncing) return
    if (!source) samples = []
    syncing = true
    try {
      if (valid(color)) {
        const [r, g, b] = decode(color),
          max = Math.max(r, g, b),
          d = max - Math.min(r, g, b)
        // A drag already supplied exact HSV coordinates. Converting the
        // rounded RGB bytes back on each move would make the handle jump.
        // Gray also has no unique hue, so retain the previous one.
        if (source !== 'drag') {
          if (d) h = (((max === r ? (g - b) / d : max === g ? 2 + (b - r) / d : 4 + (r - g) / d) + 6) % 6) / 6
          s = max ? d / max : 0
          v = max / 255
        }
        if (source !== 'rgb') channels.forEach((e, i) => e.SetText(String([r, g, b][i])))
        if (source !== 'hex') hex.SetText(color.slice(1))
      }
    } finally {
      syncing = false
    }
    changed.Fire()
  }
  hex.Changed.Connect(() => {
    if (syncing) return
    const text = hex.Text().trim().replace(/^#/, '')
    if (text !== hex.Text()) hex.SetText(text)
    sync(value(), 'hex')
  })
  for (const e of channels)
    e.Changed.Connect(() => {
      if (!syncing) sync(values().every(validChannel) ? encode(values().map(Number)) : null, 'rgb')
    })

  // Build gradients as canvas shapes so the panel can use the current
  // hue without generating a separate image for every color.
  function gradient(
    width: number,
    height: number,
    colors: string[],
    vertical = false,
  ): NonNullable<UiCanvasProps['shapes']>[number] {
    return {
      kind: 'rect',
      rect: [0, 0, width, height],
      gradient: {
        kind: 'linear',
        from: [0, 0],
        to: vertical ? [0, height] : [width, 0],
        stops: colors.map((color, i) => ({ offset: i / (colors.length - 1), color: ui.hex(color) })),
      },
    }
  }

  // Share pointer handling between the one-dimensional hue slider and
  // the two-dimensional plane. Coordinates arrive as fractions of the
  // control dimensions.
  function strip(hue: boolean, panelWidth: number) {
    const width = hue ? panelWidth - 84 : panelWidth
    const height = hue ? 16 : 168
    const shapes = hue
      ? [gradient(width, height, ['#ff0000', '#ff00ff', '#0000ff', '#00ffff', '#00ff00', '#ffff00', '#ff0000'])]
      : [
          gradient(width, height, ['#ffffff', encode(rgb(h, 1, 1))]),
          gradient(width, height, ['#00000000', '#000000ff'], true),
        ]
    return (
      <row
        key={hue ? 'picker-hue' : 'picker-sv'}
        w={width}
        h={height}
        onDrag={(e) => {
          if (e.cancelled || e.fx == null || (!hue && e.fy == null)) return
          // The hue strip runs in reverse. On the plane, moving down reduces
          // brightness because screen coordinates start at the top.
          if (hue) h = 1 - clamp(e.fx)
          else {
            s = clamp(e.fx)
            v = 1 - clamp(e.fy ?? 0)
          }
          sync(encode(rgb(h, s, v)), 'drag')
        }}
      >
        <canvas w={width} h={height} viewBox={[width, height]} shapes={shapes} />
        <box
          w={14}
          h={14}
          radius={7}
          border={ui.hex('#ffffff')}
          borderWidth={2}
          fill={ui.hex(encode(rgb(h, hue ? 1 : s, hue ? 1 : v)))}
          pin={{
            left: Math.round((width - 14) * (hue ? 1 - h : s)),
            top: hue ? 1 : Math.round((height - 14) * (1 - v)),
          }}
        />
      </row>
    )
  }

  // Take the available width from the embedding dialog. Badge editing
  // and standalone color selection have different space for fields.
  function panel(width = 288) {
    const channelWidth = Math.round((width - 24) * 0.22)
    const field = (key: string, editor: Editor, w: number, invalid: boolean) => (
      <col gap={5} align="center">
        <field key={'picker-' + key} label={key.toUpperCase()} editor={editor} w={w} invalid={invalid} />
        {weak(key.toUpperCase())}
      </col>
    )
    return (
      <col w={width} gap={10}>
        {strip(false, width)}
        <row gap={10} align="center">
          <box
            key="picker-dropper"
            role="button"
            focusable={true}
            label={tr('color.sample')}
            help={tr('color.sample')}
            w={32}
            h={32}
            center={true}
            radius={6}
            hover="surface-hover"
            onPress={() => {
              // Sample the current palette only when the user opens it.
              // Canonicalize case before deduplication so two spellings of a
              // color share a swatch.
              samples = samples.length
                ? []
                : [
                    ...new Set(
                      usedColors()
                        .filter(valid)
                        .map((c) => c.toLowerCase()),
                    ),
                  ]
              changed.Fire()
            }}
          >
            <canvas
              w={19}
              h={19}
              viewBox={[24, 24]}
              shapes={[
                {
                  kind: 'path',
                  d: 'M14 6l3-3a2.83 2.83 0 0 1 4 4l-3 3 M12 5l7 7 M14 7L4 17l-1 4 4-1 10-10',
                  stroke: 'text-strong',
                  strokeWidth: 1.5,
                  cap: 'round',
                  join: 'round',
                },
              ]}
            />
          </box>
          <box
            key="picker-preview"
            w={32}
            h={32}
            radius={16}
            fill={ui.hex(encode(rgb(h, s, v)))}
            border="border-weak"
            borderWidth={1}
          />
          {strip(true, width)}
        </row>
        {samples.length ? (
          <col gap={6} w={width}>
            {weak(tr('color.sample'))}
            <row w={width} wrap={true} gap={6}>
              {samples.map((color) => (
                <box
                  key={'sample-' + color}
                  w={23}
                  h={23}
                  radius={6}
                  border="border-weak"
                  borderWidth={1}
                  role="button"
                  focusable={true}
                  label={color}
                  help={color}
                  fill={ui.hex(color)}
                  onPress={() => sync(color)}
                />
              ))}
            </row>
          </col>
        ) : null}
        <row gap={8}>
          {field('hex', hex, width - 24 - 3 * channelWidth, !valid(value()))}
          {channels.map((e, i) => field('rgb'[i], e, channelWidth, !validChannel(e.Text())))}
        </row>
        {ready() ? null : weak(tr('color.hint'))}
      </col>
    )
  }
  // Release the pending callback on dismissal so reopening the picker
  // cannot write to the previous setting.
  const close = () => {
    save = null
    host.svc('Dialog').Close()
  }
  ctx.AddDialog({
    id: 'group-color',
    title: tr('color.choose'),
    size: 'small',
    onDismiss: () => {
      save = null
    },
    // A focus change can occur without a color change. Caching the
    // entire dialog by the changed signal would leave the editor in its
    // previous focus state.
    render: () => (
      <col px={12} py={10} gap={8} align="center">
        {panel(456)}
        <row w="full" gap={8} justify="end">
          {button(tr('action.cancel'), close)}
          {button(
            tr('action.ok'),
            () => {
              if (!ready() || !save) return
              const apply = save,
                color = value()
              close()
              apply(color)
            },
            { key: 'picker-save', disabled: !ready(), variant: 'primary' },
          )}
        </row>
      </col>
    ),
  })
  return {
    value,
    panel,
    ready,
    sync,
    open: (color: string, apply: (value: string) => void) => {
      save = apply
      sync(color)
      host.svc('Dialog').Open('group-color')
    },
  }
}
export { picker }
