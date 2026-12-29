import { GROUP } from '../constants/groups'
import { tr } from '../i18n/index'
import { button } from '../components/controls'
import type { Host, Group, ProjectRow } from '../types/types'

interface Options {
  host: Host
  project?: ProjectRow
  section: Group
  key: string
  name: string
  searching: boolean
  hasRows: boolean
  batch: boolean
  begin: (key: string, name: string) => void
  quick: (group: Group, anchor: string) => Promise<void>
  remember: (id: string) => void
}

// Build actions only when Desktop mounts this virtual header. The caller
// owns folding and draft registration so callbacks see the current store.
export function headerActions(options: Options) {
  const { host, project, section, key, name, searching, hasRows, batch, begin } = options
  const actions = []
  if (!batch) {
    if (!searching && (project || key === GROUP.CHATS))
      actions.push(
        button(
          '＋',
          () => {
            // Wait for a real tab ID before opening the group. Both project
            // creation and asynchronous scratch creation can fail without
            // creating a draft.
            const remember = (id?: string | null) => {
              if (!id) return
              options.remember(id)
            }
            if (project) remember(host.create(project))
            else task.spawn(async () => remember(await host.createChat()))
          },
          { help: tr('sidebar.newSession'), revealOnHover: true, w: 22 },
        ),
      )
    // A matching header remains a valid batch entry during search.
    // Creation and configuration controls stay unavailable until
    // ordinary browsing resumes.
    if (!searching || hasRows)
      actions.push(
        button('☑', () => begin(key, name), {
          label: tr('batch.start', { name }),
          help: tr('batch.title'),
          focusReturn: 'batch-toolbar',
          revealOnHover: true,
          w: 22,
        }),
      )
    if (!project && !searching)
      actions.push(
        button('⚙', () => options.quick(section, 'options-' + key), {
          key: 'options-' + key,
          help: tr('group.settings'),
          w: 24,
        }),
      )
  }
  return actions
}
