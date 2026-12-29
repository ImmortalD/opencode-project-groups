import type { Host, Snapshot, Store, SessionRow } from '../types/types'
import { GROUP } from '../constants/groups'
import { draftId, sessionKey, projectKey, orderKey, isDraftTab } from '../core/keys'
import { groups, decorate, hasProject, directoryKey } from '../core/groups'
import { eligible } from '../core/query'
import { tr } from '../i18n/index'
import { batchRows, isSessionGroup } from './batch-menu'

// Capture the sessions that already existed when a draft first
// appeared. This distinguishes a first send from navigating the
// same tab to an old conversation.
interface Pending {
  server: string
  projectId?: string
  existing?: Set<string>
  created: number
}

// A tracker belongs to one Desktop window. It follows native tab
// identity until the server creates a session or the user closes the draft.
export function draftTracker(
  host: Host,
  store: Store,
  revealDraft: (key: string, index: number, size: number) => void,
) {
  const system = host.svc('System')
  const tabs = host.svc('Tabs')
  const drafts = new Map<string, Pending>()
  let cached: { source: Snapshot; signature: string; data: Snapshot } | undefined

  // The plugin knows the intended project at creation time, even if
  // the project has no sessions from which to infer a directory mapping yet.
  function remember(id: string, source: Snapshot, projectId?: string) {
    if (!source.server) return
    drafts.set(id, {
      server: source.server,
      projectId,
      created: system.Now(),
      existing: new Set(source.sessions.filter((x) => !x.draftTab).map((x) => x.id)),
    })
    cached = undefined
  }

  // Merge drafts at the sidebar boundary. Search, counters, drag
  // targets and post-confirmation checks all see the same rows while
  // server data stays free of temporary IDs.
  function snapshot(display = false): Snapshot {
    const source = host.snapshot(display)
    const server = source.server
    if (!server) return source
    // Require both draft kind and an absent session ID. During the send
    // transition Desktop can expose a session ID before the tab kind changes.
    const open = (tabs.List?.() ?? []).filter((t) => t.server === server && isDraftTab(t))
    if (!open.length) {
      cached = undefined
      return source
    }
    // Native tab changes do not necessarily invalidate the server
    // snapshot. Include tab metadata in the display cache key and
    // bypass reuse for actions.
    const signature = display ? JSON.stringify(open) : ''
    if (display && cached?.source === source && cached.signature === signature) return cached.data
    const directories = new Map<string, string>()
    const add = (path: unknown, id?: string | null) => {
      if (!hasProject(id)) return
      const key = directoryKey(path)
      if (key) directories.set(key, id)
    }
    // Later entries win: an explicit project root outranks a sandbox, and both
    // outrank a directory inferred from an older session.
    for (const row of source.sessions) add(row.directory, row.projectId)
    for (const project of source.projects) for (const path of project.sandboxes ?? []) add(path, project.id)
    for (const project of source.projects) add(project.directory, project.id)
    let existing: Set<string> | undefined
    let active = source.active
    const rows: SessionRow[] = []
    for (const tab of open.reverse()) {
      const id = draftId(tab.id)
      const pending: Pending = drafts.get(tab.id) ?? { server, created: system.Now() }
      // Native drafts can predate plugin startup. Wait for a successful
      // session load before capturing the baseline and share that set
      // across tabs observed together.
      if (!pending.existing && !source.loading && !source.error) {
        existing ??= new Set(source.sessions.map((x) => x.id))
        pending.existing = existing
      }
      drafts.set(tab.id, pending)
      const projectId = directories.get(directoryKey(tab.directory)) ?? pending.projectId
      // The routed session may still refer to the previously open
      // conversation. An active draft takes precedence for sidebar highlighting.
      if (tab.active) active = id
      rows.push({
        id,
        serverId: server,
        draftTab: tab.id,
        projectId,
        directory: tab.directory,
        title: tab.title || tr(projectId ? 'session.new' : 'sidebar.newChat'),
        input: host.input.draftHas(server, tab.id),
        created: pending.created,
        updated: pending.created,
      })
    }
    const data = { ...source, active, sessions: [...rows, ...source.sessions] }
    if (display) cached = { source, signature, data }
    return data
  }

  // Closing removes the temporary key. Sending replaces it in place
  // so a manually positioned draft stays where the user put it.
  function trackDraft(s?: Session | null) {
    if (!drafts.size) return
    const list = tabs.List()
    for (const [id, pending] of drafts) {
      const tab = list.find((t) => t.id === id && t.server === pending.server)
      // Tab and route changes arrive separately. Keep the draft's position
      // until both identify the same session, unless the tab has closed.
      if (tab && (!s || s.serverId !== pending.server || tab.sessionId !== s.id)) continue
      drafts.delete(id)
      cached = undefined
      const p = store.get()
      const orders = { ...p.orders }
      const flags = { ...p.flags }
      const old = sessionKey(pending.server, draftId(id))
      // Reusing the tab to open an existing session must not transfer the draft's pin or order.
      const sent = tab && s && !pending.existing?.has(s.id) ? s : undefined
      const key = sent && sessionKey(sent.serverId, sent.id)
      const lists = sent
        ? hasProject(sent.projectId)
          ? [projectKey(sent.serverId, sent.projectId), GROUP.RECENT]
          : [GROUP.CHATS]
        : []
      const targets = lists.map((k) => orderKey(pending.server, k))
      let changed = !!flags[old]
      // Only the pin follows the session. The draft title and other
      // temporary flags belong to the unsent tab and must disappear when
      // its identity changes.
      if (key && flags[old]?.pin) flags[key] = { ...flags[key], pin: true }
      delete flags[old]
      // The real ID may already have entered a list during the route
      // change. Remove that duplicate before replacing the draft at its
      // saved position.
      for (const [order, values] of Object.entries(orders)) {
        if (!values.includes(old)) continue
        changed = true
        orders[order] =
          key && targets.includes(order)
            ? values.filter((v) => v !== key).map((v) => (v === old ? key : v))
            : values.filter((v) => v !== old)
      }
      // Recompute placement with the transferred pin before revealing a
      // page. Projects and Recent may use different limits, filters and
      // sort directions.
      if (key) {
        const g = groups(decorate(snapshot(), { ...p, flags }))
        for (const k of lists) {
          const order = orderKey(pending.server, k)
          const cfg = isSessionGroup(k) ? p.config[k] : p.config.projects
          if (orders[order] && !p.orders[order].includes(old)) {
            orders[order] = [key, ...orders[order].filter((x) => x !== key)]
            changed = true
          }
          const rows = eligible(batchRows(g, k), cfg, system.Now(), false, false, orders[order])
          revealDraft(
            k,
            rows.findIndex((x) => x.key === key),
            cfg.maxRows,
          )
        }
      }
      if (changed) store.set({ orders, flags })
    }
  }
  return { remember, tabs, trackDraft, snapshot }
}
