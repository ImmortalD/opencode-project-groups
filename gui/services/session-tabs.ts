import { directoryKey } from '../core/groups'
import { tr } from '../i18n/index'
import type { Project, SessionRow } from '../types/types'

export function sessionTabs(
  svc: WindowContext['GetService'],
  current: () => string | null,
  notify: (title: string) => void,
) {
  const api = svc('Server'),
    sessions = svc('Sessions'),
    tabs = svc('Tabs')
  // Focus the original draft tab so Desktop restores its composer and
  // attachments. Opening another tab for its directory would create a
  // distinct draft.
  function open(row: SessionRow) {
    if (row.serverId !== current()) return false
    if (row.draftTab) {
      tabs.Focus(row.draftTab)
      return true
    }
    const ok = tabs.Open({ server: row.serverId, sessionId: row.id })
    if (!ok) notify(tr('error.open'))
    return !!ok
  }
  function create(project?: Project | null) {
    const server = current()
    if (!server || (project && project.serverId !== server)) return
    let directory = project?.directory ?? undefined
    if (project) {
      // Prefer the path spelling already recognized by Desktop. Windows
      // drive letters and separators can differ even when two strings
      // name the same directory.
      const root = directoryKey(directory)
      const known = sessions
        .List({ server })
        .find(
          (s) =>
            s.serverId === server &&
            s.projectId === project.id &&
            !s.parentId &&
            s.directory &&
            (!root || directoryKey(s.directory) === root),
        )
      directory = known?.directory || directory
      if (!directory) {
        notify(tr('error.createDraft'))
        return
      }
    }
    const ok = tabs.Open({ server, directory })
    if (!ok) notify(tr('error.createDraft'))
    return ok
  }

  // Standalone chats need a scratch directory issued by the active
  // server. Opening a tab without it could attach the draft to the
  // default project.
  async function createChat() {
    const server = current()
    if (!server) return null
    try {
      const res = await api.RequestAsync<{ directory?: string }>(
        'POST',
        '/api/experimental/location/scratch',
        undefined,
        { server },
      )
      if (!res.ok || typeof res.json?.directory !== 'string' || !res.json.directory)
        throw Error(tr('error.scratch'))
      // The user may switch servers while the directory is being created.
      // A path returned by one server has no meaning on another.
      if (current() !== server) return null
      const id = tabs.Open({ server, directory: res.json.directory })
      if (!id) throw Error(tr('error.openDraft'))
      return id
    } catch (e) {
      notify(tr('error.chat', { reason: String(e instanceof Error ? e.message : e) }))
      return null
    }
  }

  return { open, create, createChat }
}
