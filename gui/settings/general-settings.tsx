import { GROUP } from '../constants/groups'
import { labels, directoryPath, directoryFilter } from '../core/groups'
import { button, weak, movable } from '../components/controls'
import { setting, block, card } from '../components/forms'
import { tr } from '../i18n/index'
import type { Host, Store } from '../types/types'

// Keep the directory editor alive across tab changes. Register it in
// the same order as before so Desktop can restore the right field on reload.
export function generalSettings(ctx: WindowContext, host: Host, store: Store) {
  const { set } = store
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
  return (nodes: UiNode[], section: (i: number, build: () => UiNode[]) => void) => {
    const p = store.get()
    nodes.push(
      card(
        [
          setting(
            tr('sidebar.hideNative'),
            p.hideNativeSessions ? tr('sidebar.hideHint') : tr('sidebar.keepHint'),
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
  }
}
