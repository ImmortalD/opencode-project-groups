import { draftId, isDraftTab, sessionKey } from '../core/keys'

// Composer exposes only the active editor. Remember which sessions
// have unsent content so inactive rows can still show a typing
// indicator. Store only identities; Desktop owns the text and attachments.

interface InputTarget {
  key: string
  id: string
  draft: boolean
}

// Routing and composer restoration are asynchronous. All task
// delays below are in seconds and apply to different points in
// that lifecycle.
const STARTUP_DELAY = 0.2
const RESTORE_DELAY = 0.25
const SUBMIT_DELAY = 0.3
const CALIBRATION_INTERVAL = 30

function connectInput(ctx: WindowContext, invalidate: () => void) {
  // Composer and tab capabilities vary by Desktop version. A missing
  // optional service should disable only the behavior that relies on it.
  function optional<T>(read: () => T): T | undefined {
    try {
      return read()
    } catch {
      return undefined
    }
  }
  const composer = optional(() => ctx.GetService('Composer'))
  const sessions = optional(() => ctx.GetService('Sessions'))
  const tabs = optional(() => ctx.GetService('Tabs'))
  // Accept a store only if it supports both reading and writing. The
  // current window can still track input changes in memory without
  // durable storage.
  const store = (() => {
    try {
      const value = ctx.GetService('Store')?.Value<string[]>('input', [])
      return value && typeof value.Get === 'function' && typeof value.Set === 'function' ? value : null
    } catch {
      return null
    }
  })()

  const remembered = new Set<string>()
  let written = ''
  // Tab IDs are local to this window. Keep draft indicators in memory
  // so another window cannot mistake a reused tab ID for its own draft.
  const pending = new Set<string>()
  let timer: TaskHandle | null = null

  function load(raw: unknown): Set<string> {
    return new Set(Array.isArray(raw) ? raw.filter((x): x is string => typeof x === 'string' && !!x) : [])
  }

  // Store snapshots represent sets, so a change of serialization
  // order alone should not cause a redraw of every group.
  function replace(next: Set<string>): boolean {
    let changed = next.size !== remembered.size
    if (!changed) for (const key of next) if (!remembered.has(key)) changed = true
    if (!changed) return false
    remembered.clear()
    for (const key of next) remembered.add(key)
    return true
  }

  // Canonical ordering gives equivalent sets the same signature
  // across windows. Compare against the last successful write to
  // avoid echoing unchanged state.
  function persist() {
    if (!store) return
    const list = Array.from(remembered).sort()
    const next = JSON.stringify(list)
    if (next === written) return
    try {
      store.Set(list)
      written = next
    } catch {
      // Keep the previous signature when persistence fails. The in-memory
      // indicator remains usable and a later write can retry the change.
    }
  }

  if (store) {
    replace(load(store.Get()))
    written = JSON.stringify(Array.from(remembered).sort())
    try {
      // Another window may have updated a session that is inactive here.
      // Apply the full incoming set without writing the same values
      // back to Store.
      store.Changed?.Connect?.((raw: unknown) => {
        const incoming = load(raw)
        const signature = JSON.stringify(Array.from(incoming).sort())
        if (signature === written) return
        written = signature
        if (replace(incoming)) invalidate()
      })
    } catch {}
  }

  // The sidebar cares about the transition between empty and
  // nonempty. Further keystrokes in a nonempty editor need neither a
  // repaint nor a storage write.
  function mark(key: string, value: boolean) {
    if (value) {
      if (remembered.has(key)) return
      remembered.add(key)
    } else {
      if (!remembered.has(key)) return
      remembered.delete(key)
    }
    invalidate()
    persist()
  }

  // During navigation the host may expose a composer object with no
  // active editor. Treat that interval as unknown so it cannot clear
  // a remembered indicator.
  function composerActive(): boolean {
    if (!composer) return false
    try {
      return typeof composer.Active === 'function' ? composer.Active() !== false : true
    } catch {
      return false
    }
  }

  // Prefer IsEmpty because a composer with attachments can have no
  // text. Older hosts exposing only Text can report only the textual
  // part of a draft.
  function readComposer(): boolean | undefined {
    if (!composer) return
    try {
      if (typeof composer.IsEmpty === 'function') return !composer.IsEmpty()
      if (typeof composer.Text === 'function') {
        const text = composer.Text()
        return typeof text === 'string' && text.trim().length > 0
      }
    } catch {
      // A transient host error is not evidence of an empty editor.
      return undefined
    }
  }

  function activeTab(): TabInfo | undefined {
    try {
      const list = tabs?.List?.()
      return Array.isArray(list) ? list.find((tab) => tab.active) : undefined
    } catch {
      return undefined
    }
  }

  // Check the active draft first. Sessions.Routed can still identify
  // the previous conversation during a tab switch, and assigning
  // input to it would color the wrong row.
  function target(): InputTarget | null {
    const tab = activeTab()
    if (tab && isDraftTab(tab)) return { key: sessionKey(tab.server, draftId(tab.id)), id: tab.id, draft: true }
    const routed = optional(() => sessions?.Routed?.())
    if (routed?.id) {
      const serverId = routed.serverId ?? tab?.server ?? ''
      return { key: sessionKey(serverId, routed.id), id: routed.id, draft: false }
    }
    if (tab?.kind === 'session' && tab.sessionId) {
      return { key: sessionKey(tab.server ?? '', tab.sessionId), id: tab.sessionId, draft: false }
    }
    return null
  }

  // Draft indicators use the same transition rule as persisted
  // sessions but never enter the shared set of server session IDs.
  function flipDraft(key: string, next: boolean) {
    if (pending.has(key) === next) return
    if (next) pending.add(key)
    else pending.delete(key)
    invalidate()
  }

  // A first read after navigation may see an empty editor before its
  // draft loads. Only an explicit input event or a later strong check
  // may clear the previous record.
  function syncActive(strong = false) {
    if (!composer) return
    const active = composerActive()
    const cur = target()
    if (!active || !cur) return
    const value = readComposer()
    if (value === undefined) return
    if (value || strong) (cur.draft ? flipDraft : mark)(cur.key, value)
  }

  // Resolve the active target when the delay expires. A callback
  // scheduled before another tab switch must never assign the new
  // editor's content to the old tab.
  function scheduleSync(seconds: number, strong: boolean) {
    if (typeof task === 'undefined' || !task?.delay) {
      syncActive(strong)
      return
    }
    task.delay(seconds, () => syncActive(strong))
  }

  // Show existing content as soon as it is available. Wait for
  // restoration before treating an empty composer as evidence that
  // the user cleared it.
  function calibrate() {
    scheduleSync(0, false)
    scheduleSync(RESTORE_DELAY, true)
  }

  function connect<T extends unknown[]>(signal: Signal<T> | undefined, fn: () => void) {
    optional(() => signal?.Connect?.(fn))
  }

  connect(composer?.TextChanged, () => syncActive(true))
  // Submission can replace a draft tab with a real session. Clear the
  // submitting identity immediately and check the active composer
  // again after routing settles.
  connect(composer?.Submitted, () => {
    const cur = target()
    if (cur?.draft) flipDraft(cur.key, false)
    else if (cur?.key) mark(cur.key, false)
    scheduleSync(SUBMIT_DELAY, true)
  })
  connect(sessions?.RoutedChanged, () => calibrate())
  connect(tabs?.Changed, () => {
    // Drop indicators for both closed drafts and tabs that acquired a
    // session ID. Restrict cleanup to pending tabs so ordinary sessions
    // retain their saved state.
    if (pending.size && tabs?.List) {
      const open = new Set<string>(
        tabs
          .List()
          .filter(isDraftTab)
          .map((t) => sessionKey(t.server, draftId(t.id))),
      )
      for (const key of pending) if (!open.has(key)) pending.delete(key)
    }
    calibrate()
  })

  function cancelTimer() {
    try {
      timer?.cancel?.()
    } catch {}
    timer = null
  }

  // Keep a single recurring check for host-side edits that do not
  // emit a text event. The window disposal handler owns cancellation
  // of the outstanding task.
  function scheduleTimer() {
    if (typeof task === 'undefined' || !task?.delay) return
    timer = task.delay(CALIBRATION_INTERVAL, () => {
      timer = null
      // Reconcile external edits against the active composer only.
      // Reading other drafts would require opening their tabs.
      syncActive(true)
      scheduleTimer()
    })
  }

  function stop() {
    cancelTimer()
  }

  // Start with a weak read so restored text can add an indicator
  // without erasing stored flags during startup.
  scheduleSync(STARTUP_DELAY, false)
  scheduleTimer()
  connect(ctx.Disposing, stop)

  return {
    forget(keys: Iterable<string>) {
      let changed = false
      for (const key of keys) if (remembered.delete(key)) changed = true
      if (changed) {
        persist()
        invalidate()
      }
    },
    has(serverId: string, id: string) {
      return remembered.has(sessionKey(serverId ?? '', id))
    },
    draftHas(server: string, tab: string) {
      return pending.has(sessionKey(server, draftId(tab)))
    },
    stop,
  }
}

export { connectInput }
