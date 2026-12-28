import { navigationSettings } from './navigation-settings'
import { GROUP } from '../constants/groups'
import { tr } from '../i18n/index'
import { iconSettings } from './icon-settings'
import type { Host, Store, Config, Group } from '../types/types'
import { groups, labels, decorate, directoryPath, directoryFilter } from '../core/groups'
import { button, weak, toggle, movable } from '../components/controls'
import { groupSettings, sample } from './group-settings'
import { summaryItems, inlineSummary } from '../components/display'
import { defaults, orderGroup } from '../core/preferences'
import { picker } from '../components/color'
import { style } from '../components/icons'
import { setting, block, card, numericInputs } from '../components/forms'
const keys = Object.keys(labels) as Group[]

// The page owns long-lived editors and expansion state. Individual
// sections are rebuilt from current preferences as they become visible.
function registerSettings(ctx: WindowContext, host: Host, changed: ScriptSignal, store: Store) {
  const colors = picker(ctx, host, changed, () => {
    const p = store.get()
    return [
      ...keys.flatMap((key) => Object.values(p.config[key].headerSummaryDotColors)),
      ...Object.values(p.config.projects.projectSummaryDotColors ?? {}),
      p.nav.numberColor,
      ...groups(decorate(host.snapshot(), p)).projects.map((project) => style(p, project).color),
    ]
  })
  const icons = iconSettings(ctx, host, changed, store, colors)
  const redraw = () => changed.Fire()

  let tab = 'display',
    open: number[] = []
  const { dispatch, set } = store
  const directory = ctx.CreateEditor()

  // Normalize typed and picked paths through the same validation. An
  // existing parent rule already covers all of its descendants.
  function addDirectory() {
    const path = directoryPath(directory.Text()),
      roots = store.get().hiddenDirectories
    if (!path) return host.notify(tr('directory.invalid'))
    if (directoryFilter(roots)(path)) return host.notify(tr('directory.duplicate'))
    directory.SetText('')
    set({ hiddenDirectories: [...roots, path] })
  }

  // Picking a folder fills the editor first. Only the separate add
  // action changes which sessions appear in the sidebar.
  function pickDirectory() {
    task.spawn(async () => {
      try {
        const path = await host.svc('Workspace').PickDirectoryAsync()
        if (path) directory.SetText(path)
      } catch {
        host.notify(tr('directory.pickerFailed'))
      }
    })
  }
  const inputs = numericInputs(ctx, host)
  const { spinner } = inputs
  const pages = new Map<Group, { signature: string; limits: Map<string, number> }>()
  // Start the example at one minute and five seconds. Keep the same
  // origin when switching tabs so the sample timer stays continuous.
  const started = host.svc('System').Now() - 65000

  function render() {
    const headings = [tr('settings.sidebar'), ...Object.values(labels)]
    const descriptions = [
      tr('group.running.description'),
      tr('group.unread.description'),
      tr('group.projects.description'),
      tr('group.recent.description'),
      tr('group.chats.description'),
    ]

    const p = store.get(),
      snap = decorate(host.snapshot(), p),
      g = groups(snap)

    const heading = [
      <text size={13} color="text-weak" wrap={true} mb={8}>
        {tr('settings.description')}
      </text>,
      <tabs
        value={tab}
        variant="underline"
        items={[
          { id: 'display', label: tr('settings.display') },
          { id: 'icons', label: tr('settings.icons') },
          { id: 'nav', label: tr('settings.navigation') },
        ]}
        onChange={(e) => {
          tab = e.value ?? tab
          redraw()
        }}
      />,
    ]

    const nodes: UiNode[] = []

    // Section zero holds global controls. The remaining indices address
    // groups, each with its own expansion state and reset target.
    function section(i: number, build: () => UiNode[]) {
      const key = keys[i - 1],
        c = p.config[key]
      const base = key && defaults(key)
      // A drag changes the stored order even when every visible control
      // matches its default. Such groups still need an enabled reset action.
      const custom =
        key &&
        ((Object.keys(base) as (keyof Config)[]).some((k) => JSON.stringify(base[k]) !== JSON.stringify(c[k])) ||
          Object.keys(p.orders).some((id) => orderGroup(id) === key))
      const expanded = open.includes(i)
      const toggleSection = () => {
        open = toggle(open, i)
        redraw()
      }
      const header = (
        <frame
          layout={false}
          enter="none"
          exit="none"
          key={'section-' + i}
          direction="row"
          w="full"
          align="center"
          gap={6}
          py={9}
          pr={4}
          mt={5}
          radius={6}
          focusable={true}
          role="button"
          label={tr(expanded ? 'action.collapse' : 'action.expand', { name: headings[i] })}
          hover="surface-hover"
          onPress={toggleSection}
          keys={['Enter', ' ']}
          onKey={(e) => {
            if (e.keyName === 'Enter' || e.keyName === ' ') toggleSection()
          }}
        >
          <text size={15} weight="bold" color="text-strong">
            {headings[i]}
          </text>
          {key ? inlineSummary(summaryItems(c, sample(key), 'headerSummary'), { shrink: true }) : null}
          <box grow={1} />
          {p.hidden.includes(key) ? weak(tr('group.hidden')) : null}
          {custom ? weak(tr('group.customized')) : null}
          <text size={16} color="text-weak" w={16} textAlign="center">
            {expanded ? '⌄' : '›'}
          </text>
        </frame>
      )
      const children = [header]
      // Build expensive previews only for expanded sections. Keep their
      // editors and saved limits outside this conditional subtree.
      if (expanded) {
        if (key) children.push(weak(descriptions[i - 1]))
        if (i === 1 || i === 2)
          children.push(
            <text size={12} color="text-interactive" wrap={true}>
              {tr('group.statusHint')}
            </text>,
          )
        children.push(card(build(), 'panel-' + i))
        if (key)
          children.push(
            <row w="full" align="center" gap={6} justify="end" layout={false}>
              {p.undo?.key === key ? weak(tr('group.restored', { group: labels[key] })) : null}
              {p.undo?.key === key ? button(tr('action.undo'), () => dispatch({ undo: true })) : null}
              {button(
                tr('action.reset'),
                () => {
                  pages.delete(key)
                  inputs.reset(key)
                  dispatch({ only: key, reset: true })
                },
                { variant: 'outline', disabled: !custom },
              )}
            </row>,
          )
      }
      nodes.push(
        <col key={'group-' + i + '-' + open.join('-')} w="full" gap={8} layout={false} enter="none" exit="none">
          {children}
        </col>,
      )
    }

    function display() {
      nodes.push(
        card(
          [
            setting(
              tr('sidebar.hideNative'),
              p.hideNativeSessions
                ? tr('sidebar.hideHint')
                : tr('sidebar.keepHint'),
              [
                weak(p.hideNativeSessions ? tr('common.on') : tr('action.close')),
                <switch
                  key="hide-native"
                  label={tr('sidebar.hideNative')}
                  checked={p.hideNativeSessions}
                  onChange={(e) => set({ hideNativeSessions: e.checked })}
                />,
              ],
            ),
          ],
          'native',
        ),
      )
      nodes.push(
        card(
          [
            block(
              tr('directory.hidden'),
              tr('directory.description'),
              <col w="full" gap={8}>
                <row w="full" gap={8} align="center" wrap={true}>
                  <field
                    key="hidden-path"
                    editor={directory}
                    label={tr('directory.path')}
                    placeholder={tr('directory.placeholder')}
                    grow={1}
                    shrink={true}
                    minW={150}
                    size="small"
                    onSubmit={addDirectory}
                  />
                  {button(tr('directory.choose'), pickDirectory, { variant: 'outline' })}
                  {button(tr('action.add'), addDirectory, { variant: 'primary' })}
                </row>
                {p.hiddenDirectories.map((path) => (
                  <row w="full" align="center" gap={8}>
                    <text size={12} grow={1} shrink={true} minW={0} truncate={true} help={path}>
                      {path}
                    </text>
                    {button(tr('action.remove'), () =>
                      set({ hiddenDirectories: store.get().hiddenDirectories.filter((x) => x !== path) }),
                    )}
                  </row>
                ))}
              </col>,
            ),
          ],
          'hidden-directories',
        ),
      )
      section(0, () => [
        ...(
          [
            [GROUP.RUNNING, tr('sidebar.runningHint')],
            [GROUP.UNREAD, tr('group.unread.description')],
            [GROUP.RECENT, tr('sidebar.recentHint')],
            [GROUP.CHATS, tr('sidebar.chatsHint')],
          ] as const
        ).map(([k, desc]) => {
          const title = tr('group.show', { group: labels[k] })
          return setting(
            title,
            desc,
            <switch
              key={'show-' + k}
              label={title}
              checked={!p.hidden.includes(k)}
              onChange={(e) =>
                set({
                  hidden: e.checked ? p.hidden.filter((x) => x !== k) : Array.from(new Set([...p.hidden, k])),
                })
              }
            />,
          )
        }),
        setting(
          tr('sidebar.animateRunning'),
          tr('sidebar.animateRunningHint'),
          <switch
            key="animate-running"
            label={tr('sidebar.animateRunning')}
            checked={p.animateRunning}
            onChange={(e) => set({ animateRunning: e.checked })}
          />,
        ),
        setting(
          tr('group.order'),
          tr('group.orderHint'),
          <row gap={7} wrap={true} align="center" justify="end" shrink={true} minW={0}>
            {p.order.map((k) =>
              movable(
                'settings-order',
                p.order,
                k,
                <row
                  gap={5}
                  align="center"
                  px={8}
                  py={7}
                  radius={7}
                  fill="surface-2"
                  border="border-weak"
                  borderWidth={1}
                >
                  <text size={11} color="text-weaker">
                    {'⠿'}
                  </text>
                  <text size={12}>{labels[k]}</text>
                </row>,
                (order) => set({ order }),
              ),
            )}
          </row>,
        ),
        <text size={12} color="text-weak" lineHeight={18} wrap={true} py={14}>
          {tr('group.shortcuts')}
        </text>,
      ])

      nodes.push(
        <text size={15} weight="bold" color="text-strong" mt={8}>
          {tr('group.settings')}
        </text>,
      )
      keys.forEach((key, i) =>
        section(i + 1, () =>
          groupSettings(key, {
            p,
            g,
            snap,
            host,
            dispatch,
            spinner,
            colors,
            pages,
            started,
            redraw,
            showIcons: () => {
              tab = 'icons'
              redraw()
            },
          }),
        ),
      )
    }

    // Render just the selected page. The tab strip keeps its identity
    // as the body changes.
    if (tab === 'display') display()
    else if (tab === 'icons') icons(nodes, p, g)
    else navigationSettings(nodes, p, set, spinner, colors)
    return (
      <col w="full" gap={12} pt={2} pb={32}>
        {heading}
        {/* Key each page separately to prevent outgoing controls from fading through the new page. */}
        <col key={'settings-' + tab} w="full" gap={12} layout={false} enter="none" exit="none">
          {nodes}
        </col>
      </col>
    )
  }
  // Focus and caret movement do not increment the settings version.
  // Caching the whole page by version would suppress native editor updates.
  ctx.AddSettingsPage({
    id: 'groups',
    title: tr('title'),
    render: () => {
      changed.Version()
      return render()
    },
  })
}

export { registerSettings }
