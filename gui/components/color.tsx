import { tr } from '../i18n/index'
import type { Host } from '../types/types'
import ui from '@opencode/ui'
import { valid } from './icons'
import { button, weak } from './controls'
const clamp = (x: number) => Math.max(0, Math.min(1, x))
const encode = (rgb: number[]) => '#' + rgb.map((x) => Math.round(x).toString(16).padStart(2, '0')).join('')
const decode = (hex: string) => [1, 3, 5].map((i) => parseInt(hex.slice(i, i + 2), 16))
function rgb(h: number, s: number, v: number) {
  return [5, 3, 1].map((n) => {
    const k = (n + 6 * h) % 6
    return 255 * v * (1 - s * clamp(Math.min(k, 4 - k)))
  })
}
function picker(ctx: WindowContext, host: Host, changed: ScriptSignal) {
  const hex = ctx.CreateEditor(),
    channels = ['r', 'g', 'b'].map(() => ctx.CreateEditor())
  const values = () => channels.map((e) => e.Text())
  const validChannel = (x: string) => /^\d{1,3}$/.test(x) && +x <= 255
  const ready = () => valid(hex.Text()) && values().every(validChannel)
  let h = 0,
    s = 0,
    v = 0,
    syncing = false,
    save: ((color: string) => void) | null
  function sync(color: string | null, source?: 'drag' | 'rgb' | 'hex') {
    if (syncing) return
    syncing = true
    try {
      if (valid(color)) {
        const [r, g, b] = decode(color),
          max = Math.max(r, g, b),
          d = max - Math.min(r, g, b)
        if (source !== 'drag') {
          if (d) h = (((max === r ? (g - b) / d : max === g ? 2 + (b - r) / d : 4 + (r - g) / d) + 6) % 6) / 6
          s = max ? d / max : 0
          v = max / 255
        }
        if (source !== 'rgb') channels.forEach((e, i) => e.SetText(String([r, g, b][i])))
        if (source !== 'hex') hex.SetText(color)
      }
    } finally {
      syncing = false
    }
    changed.Fire()
  }
  hex.Changed.Connect(() => sync(hex.Text(), 'hex'))
  for (const e of channels)
    e.Changed.Connect(() => {
      if (!syncing) sync(values().every(validChannel) ? encode(values().map(Number)) : null, 'rgb')
    })
  function gradient(
    height: number,
    colors: string[],
    vertical = false,
  ): NonNullable<UiCanvasProps['shapes']>[number] {
    return {
      kind: 'rect',
      rect: [0, 0, 288, height],
      gradient: {
        kind: 'linear',
        from: [0, 0],
        to: vertical ? [0, height] : [288, 0],
        stops: colors.map((color, i) => ({ offset: i / (colors.length - 1), color: ui.hex(color) })),
      },
    }
  }
  function strip(hue: boolean) {
    const height = hue ? 16 : 144
    const shapes = hue
      ? [gradient(height, ['#ff0000', '#ffff00', '#00ff00', '#00ffff', '#0000ff', '#ff00ff', '#ff0000'])]
      : [gradient(height, ['#ffffff', encode(rgb(h, 1, 1))]), gradient(height, ['#00000000', '#000000ff'], true)]
    return (
      <row
        key={hue ? 'picker-hue' : 'picker-sv'}
        w={288}
        h={height}
        onDrag={(e) => {
          if (e.cancelled || e.fx == null || (!hue && e.fy == null)) return
          if (hue) h = clamp(e.fx)
          else {
            s = clamp(e.fx)
            v = 1 - clamp(e.fy ?? 0)
          }
          sync(encode(rgb(h, s, v)), 'drag')
        }}
      >
        <canvas w={288} h={height} viewBox={[288, height]} shapes={shapes} />
        <box
          w={14}
          h={14}
          radius={7}
          border={ui.hex('#ffffff')}
          borderWidth={2}
          fill={ui.hex(encode(rgb(h, hue ? 1 : s, hue ? 1 : v)))}
          pin={{ left: Math.round(274 * (hue ? h : s)), top: hue ? 1 : Math.round(130 * (1 - v)) }}
        />
      </row>
    )
  }
  function panel() {
    const field = (key: string, editor: Editor, w: number, invalid: boolean) => (
      <col gap={3}>
        {weak(key.toUpperCase())}
        <field key={'picker-' + key} editor={editor} size="small" w={w} invalid={invalid} />
      </col>
    )
    return (
      <col w={288} gap={12}>
        {strip(false)}
        {strip(true)}
        <row gap={6} align="end">
          {field('hex', hex, 94, !valid(hex.Text()))}
          {channels.map((e, i) => field('rgb'[i], e, 44, !validChannel(e.Text())))}
          <box
            key="picker-preview"
            w={34}
            h={30}
            radius={7}
            fill={ui.hex(encode(rgb(h, s, v)))}
            border="border-weak"
            borderWidth={1}
          />
        </row>
        {ready() ? null : weak(tr('color.hint'))}
      </col>
    )
  }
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
    render: (view) =>
      view.Memo('picker', changed.Version(), () => (
        <col pad={20} gap={16} align="center">
          {panel()}
          <row gap={8}>
            {button(tr('action.cancel'), close)}
            {button(
              tr('action.ok'),
              () => {
                if (!ready() || !save) return
                const apply = save,
                  value = hex.Text()
                close()
                apply(value)
              },
              { key: 'picker-save', disabled: !ready(), variant: 'primary' },
            )}
          </row>
        </col>
      )),
  })
  return {
    hex,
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
