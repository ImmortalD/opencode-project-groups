import { sessionKey } from '../core/keys'
import { tr } from '../i18n/index'
import type { Snapshot, Timing } from '../types/types'
import { transition } from '../core/status'
import { runTimers, waitingParents } from './run-timers'
import { sessionTabs } from './session-tabs'
import { sessionEvents } from './session-events'
import { readSessions } from './session-api'
import { sameResponse, sameSession, matchesDisplay, type Display } from './session-snapshot'
import { connectInput } from './input'
import { refreshQueue } from './refresh'

// Combine paginated server history, live Desktop sessions and
// window-local timing. Invalidate the presentation separately from
// starting a network refresh.
function connect(ctx: WindowContext, notifyChange: () => void) {
  let display: Display | undefined
  function invalidate() {
    display = undefined
    notifyChange()
  }
  const svc: WindowContext['GetService'] = ctx.GetService.bind(ctx)
  const api = svc('Server'),
    sessions = svc('Sessions'),
    input = connectInput(ctx, invalidate)
  const timers = runTimers(ctx)
  const removedListeners = new Set<(key: string) => void>()
  function onRemoved(listener: (key: string) => void) {
    removedListeners.add(listener)
  }
  const current = () => svc('Servers').Current()
  const notify = (title: string) => svc('Toast').Show({ title })
  const empty = (server: string | null): Snapshot => ({ server, projects: [], sessions: [], loading: true })
  let state = empty(current()),
    generation = 0
  // Live timing can arrive ahead of the next API page. Removed keys
  // suppress stale native rows after an archive or deletion until the
  // server lists them again.
  const live = new Map<string, Timing & { awaitingChange?: boolean }>()
  const removed = new Map<string, { server: string; id: string; boundary: number }>()
  const { requests, outcomes, flags } = sessionEvents(
    api,
    current,
    () => state,
    () => generation,
    (key) => removed.has(key),
    timers,
    invalidate,
  )

  // Bind active state to the full server and session pair. Matching
  // only the session ID could mark a reply as read in another
  // server's window.
  function updateTiming(s: Session, routed: Session | null | undefined, awaitingChange = false) {
    const key = sessionKey(s.serverId, s.id)
    const old = live.get(key)
    const active = !!routed && routed.id === s.id && routed.serverId === s.serverId
    const now = svc('System').Now()
    const next = transition(old, { busy: s.busy, active }, now)
    if (s.busy && old?.busy === false) {
      const idle = state.sessions.find((row) => row.id === s.id && row.serverId === s.serverId)?.idle
      next.started = timers.resumeStart(key, idle) ?? next.started
    }
    // Another run can start before the sidebar renders the idle state.
    // Finalize the previous interval here to keep its pause history out
    // of the new run.
    if (!s.parentId && old?.busy && !s.busy) {
      timers.apply({ ...s, started: old.started, idle: now }, false, now)
      timers.save()
    }
    live.set(key, { ...next, awaitingChange })
    display = undefined
    return next
  }
  function observe(s: Session) {
    const old = live.get(sessionKey(s.serverId, s.id))
    const changed = old?.busy !== s.busy || !!old?.awaitingChange
    const routed = sessions.Routed()
    const shown = display?.byId.get(s.id)
    const active = routed?.serverId === s.serverId && routed.id === s.id
    // Compare against the last displayed list. A notification can
    // arrive before List catches up, so comparing only consecutive
    // events could suppress the first usable update.
    if (
      !changed &&
      shown &&
      sameSession(shown, s) &&
      (!active || old?.unread === false) &&
      display?.data.active === (routed?.serverId === s.serverId ? routed.id : null)
    )
      return false
    updateTiming(s, routed)
    invalidate()
    return changed
  }
  // Fetch into temporary collections and publish the pages together.
  // This keeps partially loaded groups from replacing a complete list
  // on every page boundary.
  const refresh = refreshQueue(current, load)
  async function load() {
    const server = current(),
      token = ++generation
    if (server !== state.server) {
      display = undefined
      requests.clear()
      outcomes.clear()
      state = empty(server)
    }
    if (!server) {
      state = { ...empty(null), loading: false, error: tr('error.disconnected') }
      invalidate()
      return
    }
    // Switching servers and returning can supersede this request.
    // Check the generation after every await and before displaying
    // a late error.
    const stale = () => generation !== token || current() !== server
    try {
      const response = await readSessions(api, server, stale)
      if (!response || stale()) return
      const { projects, rows } = response
      const beforeRefresh = state
      let adjusted = false
      // A different window may have removed sessions. Retire transient
      // state only after both the complete API list and Desktop agree.
      let nativeIds: Set<string> | undefined
      const knownIds = () => (nativeIds ??= new Set(sessions.List({ server }).map((row) => row.id)))
      for (const row of beforeRefresh.sessions) {
        if (rows.has(row.id) || knownIds().has(row.id)) continue
        live.delete(sessionKey(server, row.id))
        requests.delete(row.id)
        outcomes.delete(row.id)
      }
      // A pre-deletion page is older than the local acknowledgement.
      // Only a new request can confirm a later restore or unarchive.
      if (removed.size) {
        const native = knownIds()
        for (const [key, entry] of removed) {
          if (entry.server !== server) continue
          if (entry.boundary >= token) rows.delete(entry.id)
          else if (rows.has(entry.id) || !native.has(entry.id)) removed.delete(key)
          else continue
          adjusted = true
        }
      }
      // Execution events observed since the request began are newer than
      // this response. Retire only earlier outcomes confirmed by the server.
      for (const [id, event] of outcomes)
        if (event.generation < token && rows.get(id)?.outcome != null) {
          outcomes.delete(id)
          adjusted = true
        }
      state = { server, projects, sessions: Array.from(rows.values()), loading: false }
      for (const x of state.sessions) {
        const k = sessionKey(server, x.id)
        const previous = live.get(k)
        if (previous && previous.busy !== x.busy) continue
        // A delayed response can still describe an earlier run. Never move
        // a known start backwards while the session is busy.
        if (x.busy && previous?.started != null && previous.started > (x.started ?? 0)) continue
        if (
          !previous ||
          previous.started !== x.started ||
          previous.duration !== x.duration ||
          previous.unread !== undefined
        )
          adjusted = true
        live.set(k, { busy: x.busy, started: x.started, duration: x.duration })
      }
      // Finish timing and outcome reconciliation before comparing data.
      // Skip the redraw only when both the API response and the native
      // list still match.
      if (display && !adjusted && sameResponse(beforeRefresh, state)) {
        const active = sessions.Routed()
        const activeId = active?.serverId === server ? active.id : null
        if (matchesDisplay(display, server, activeId, sessions.List({ server }))) return
      }
    } catch (e) {
      if (stale()) return
      state = { ...state, loading: false, error: String(e instanceof Error ? e.message : e) }
    }
    invalidate()
  }

  // Rendering may reuse an unchanged snapshot. Commands request a
  // fresh merge because dialogs and menus can remain open across
  // several changes.
  function snapshot(forDisplay = false): Snapshot {
    const server = current()
    if (!server || state.server !== server)
      return server ? empty(server) : { ...empty(null), error: tr('error.disconnected') }
    const active = sessions.Routed()
    const activeId = active?.serverId === server ? active.id : null
    const list = sessions.List({ server })
    // List can change before Changed fires. Recheck the live rows even
    // when there is a cached presentation for this server.
    const last = display
    if (forDisplay && last && matchesDisplay(last, server, activeId, list)) return last.data
    const rows = new Map(state.sessions.map((x) => [x.id, x]))
    for (const s of list) {
      if (s.serverId !== server || removed.has(sessionKey(server, s.id))) continue
      const prev = rows.get(s.id)
      // Keep children available for waiting-state propagation. A partial
      // native record must not lose its parent and appear as a separate
      // top-level session.
      if (s.parentId || prev?.parentId) {
        rows.set(s.id, { ...prev, ...s, parentId: s.parentId ?? prev?.parentId })
        continue
      }
      // After a successful full refresh, an idle native entry missing
      // from the API may be stale. Keep active and running sessions
      // visible while the API catches up.
      if (
        !prev &&
        !state.loading &&
        !state.error &&
        !s.busy &&
        !(active?.id === s.id && active.serverId === server)
      )
        continue
      let timing = live.get(sessionKey(server, s.id))
      // Start timing immediately if List reveals a new run first. The
      // later notification must still trigger a refresh of the server metadata.
      if (s.busy && timing?.busy === false) timing = updateTiming(s, active, true)
      rows.set(s.id, {
        ...prev,
        ...s,
        projectId: s.projectId ?? prev?.projectId,
        unread: timing?.unread ?? prev?.unread,
        duration: s.busy ? undefined : (timing?.duration ?? prev?.duration),
        started: timing?.started ?? (s.busy && !prev?.busy ? undefined : prev?.started),
      })
    }
    // Resolve ancestor waits only after merging both sources. A parent
    // and its waiting descendant can come from different pages or native tabs.
    const parents = waitingParents(rows, requests)
    const now = svc('System').Now()
    const data = {
      ...state,
      active: activeId,
      sessions: Array.from(rows.values(), (row) => flags(row, parents.has(row.id), now))
        .map((x) => ({ ...x, input: input.has(x.serverId, x.id) }))
        .sort((a, b) => (b.updated || 0) - (a.updated || 0)),
    }
    timers.save()
    // Copy native rows before caching. Desktop can mutate the same
    // object in place, which would otherwise make a rename compare
    // equal to its previous value.
    if (forDisplay) {
      const copy = list.map((s) => ({ ...s }))
      display = { list: copy, byId: new Map(copy.map((s) => [s.id, s])), data }
    }
    return data
  }

  // Remove transient execution state with the row. Late native events
  // must not recreate a pending badge or timer for a deleted session.
  function remove(key: string, server = current(), id = server ? key.slice(server.length + 1) : '') {
    if (!server) return
    timers.remove(key)
    timers.save()
    removed.set(key, { boundary: generation, server, id })
    live.delete(key)
    for (const listener of removedListeners) listener(key)
    const prefix = state.server + ':'
    if (key.startsWith(prefix)) {
      requests.delete(key.slice(prefix.length))
      outcomes.delete(key.slice(prefix.length))
    }
    state.sessions = state.sessions.filter((x) => sessionKey(x.serverId, x.id) !== key)
    invalidate()
  }
  return {
    snapshot,
    refresh,
    current,
    ...sessionTabs(svc, current, notify),
    notify,
    svc,
    observe,
    remove,
    onRemoved,
    input,
  }
}
export { connect }
