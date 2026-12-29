import { generalSettings } from './general-settings'
import { navigationSettings } from './navigation-settings'
import { tr } from '../i18n/index'
import { iconSettings } from './icon-settings'
import type { Host, Store, Config, Group, Preferences } from '../types/types'
import { groups, labels, decorate } from '../core/groups'
import { button, weak, toggle } from '../components/controls'
import { groupSettings, sample } from './group-settings'
import { summaryItems, inlineSummary } from '../components/display'
import { defaults, orderGroup } from '../core/preferences'
import { picker } from '../components/color'
import { style } from '../components/icons'
import { card, numericInputs } from '../components/forms'
const keys = Object.keys(labels) as Group[]

// The page owns long-lived editors and expansion state. Individual
// sections are rebuilt from current preferences as they become visible.
function registerSettings(ctx: WindowContext, host: Host, shared: ScriptSignal, data: ScriptSignal, store: Store) {
  const changed = ctx.CreateSignal<[]>()
  // Cache the read-only model, never the editors. Caret changes and icon
  // searches can rerender the page without another full session merge.
  function buildPreview(p: Preferences, revision: number) {
    const snap = decorate(host.snapshot(true), p)
    return { p, revision, snap, g: groups(snap) }
  }
  let preview: ReturnType<typeof buildPreview> | undefined
  function model() {
    const p = store.get(),
      revision = data.Version()
    if (!preview || preview.p !== p || preview.revision !== revision || preview.snap.server !== host.current()) {
      preview = buildPreview(p, revision)
    }
    return preview
  }
  const colors = picker(ctx, host, changed, () => {
    const p = store.get()
    return [
      ...keys.flatMap((key) => Object.values(p.config[key].headerSummaryDotColors)),
      ...Object.values(p.config.projects.projectSummaryDotColors ?? {}),
      p.nav.numberColor,
      ...model().g.projects.map((project) => style(p, project).color),
    ]
  })
  const icons = iconSettings(ctx, host, changed, store, colors)
  const redraw = () => changed.Fire()

  let tab = 'display',
    open: number[] = []
  const { dispatch, set } = store
  const general = generalSettings(ctx, host, store)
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

    const p = store.get()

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
      general(nodes, section)

      nodes.push(
        <text size={15} weight="bold" color="text-strong" mt={8}>
          {tr('group.settings')}
        </text>,
      )
      keys.forEach((key, i) =>
        section(i + 1, () =>
          groupSettings(key, {
            ...model(),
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
    else if (tab === 'icons') icons(nodes, p, model().g)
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
      shared.Version()
      changed.Version()
      return render()
    },
  })
}

export { registerSettings }
