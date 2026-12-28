import { sessionKey } from '../core/keys'
import type { SessionRow } from '../types/types'
import { waiting } from '../core/status'

// Walk the parent chain to surface requests from nested agents,
// including children without open tabs. This set controls attention
// badges independently of timing.
export function waitingParents(rows: Map<string, SessionRow>, requests: Map<string, Set<string>>) {
    const parents = new Set<string>()
    for (const row of rows.values()) {
        if (!waiting(row.status) && !requests.has(row.id)) continue
        let parent = row.parentId
        // Once an ancestor has been visited, its own chain has already been
        // traversed. This also bounds the walk if malformed data contains
        // a parent cycle.
        while (parent && !parents.has(parent)) {
            parents.add(parent)
            parent = rows.get(parent)?.parentId
        }
    }
    return parents
}

// The start identifies one execution within a session. All
// boundaries use the host's millisecond clock so restored intervals
// can be compared with server timestamps.
interface Run {
    key: string
    start: number
    // Only completed pauses count here. Keeping the open pause separate
    // lets a restart during a prompt resume from the original pause boundary.
    waited: number
    pausedAt?: number
    finished?: number
}

// Persist timing boundaries and derive elapsed seconds at render
// time. Keep a bounded history of completed waits to correct unread
// durations on later refreshes.
const MAX_FINISHED = 100
export function runTimers(ctx: WindowContext) {
    const store = ctx.GetService('Store')?.Value<Run[]>('timers', [])
    const runs = new Map<string, Run>()
    let dirty = false

    // Ignore malformed entries independently. A single damaged
    // timestamp should not discard valid timers for unrelated sessions.
    function restore(saved: Run[]) {
        if (!Array.isArray(saved)) return
        runs.clear()
        for (const r of saved) {
            if (r && typeof r.key === 'string' && Number.isFinite(r.start) && Number.isFinite(r.waited) &&
                (r.pausedAt == null || Number.isFinite(r.pausedAt)) &&
                (r.finished == null || Number.isFinite(r.finished)))
                runs.set(r.key, { ...r })
        }
    }
    // The same store can notify several windows. Restore copies so
    // local timing updates cannot mutate an object received by
    // another listener.
    if (store) {
        restore(store.Get())
        store.Changed.Connect(restore)
    }
    // On restart Desktop may report busy before the API does. A saved
    // start after the most recent idle boundary still belongs to the
    // unfinished run.
    function resumeStart(key: string, idle?: number) {
        const run = runs.get(key)
        if (run && run.finished == null && run.start > (idle ?? 0)) return run.start
    }
    function remove(key: string) {
        if (runs.delete(key)) dirty = true
    }

    // Only transitions mark the store dirty. A per-second repaint reads
    // the current clock without writing another copy of the same boundaries.
    function save() {
        if (!dirty || !store) return
        // Evict completed runs first and leave every active interval
        // intact, even when the number of running sessions exceeds
        // the history limit.
        const finished = Array.from(runs.values()).filter((r) => r.finished != null)
        if (finished.length > MAX_FINISHED) {
            finished.sort((a, b) => b.finished! - a.finished!)
            for (const r of finished.slice(MAX_FINISHED)) runs.delete(r.key)
        }
        try {
            store.Set(Array.from(runs.values(), (r) => ({ ...r })))
            dirty = false
        } catch {
            // Keep timing in memory while storage is unavailable. Leave the
            // dirty flag set to retry on the next synchronization.
        }
    }
    function apply(row: SessionRow, pause: boolean, now: number) {
        const key = sessionKey(row.serverId, row.id)
        let run = runs.get(key)
        if (!row.busy) {
            if (!run) return
            // A different server start identifies another execution. Its
            // duration must never inherit waiting time accumulated by this
            // session's previous run.
            if (row.started != null && row.started !== run.start) {
                remove(key)
                return
            }
            // Until the server supplies an idle timestamp for this run, reuse
            // the first observed finish so later refreshes cannot extend it.
            const end = row.idle != null && row.idle >= run.start ? row.idle : run.finished ?? now
            // Completion can arrive while a prompt is still open. Close that
            // interval at the execution boundary rather than at the time the
            // sidebar noticed it.
            if (run.pausedAt != null) {
                run.waited += Math.max(0, end - run.pausedAt)
                delete run.pausedAt
            }
            // Without recorded waits the host duration already has the correct
            // meaning. Only adjusted durations need a completed record for
            // future snapshots.
            if (!run.waited) return remove(key)
            if (run.finished !== end) {
                run.finished = end
                dirty = true
            }
            row.duration = Math.max(0, end - run.start - run.waited)
            return
        }
        // Use the server's busy timestamp as the run identity. Until the
        // first response arrives, prefer a saved start over the time the
        // window reopened.
        const start = row.started ?? resumeStart(key, row.idle) ?? now
        if (!run || run.start !== start || run.finished != null) {
            run = { key, start, waited: 0 }
            runs.set(key, run)
            dirty = true
        }
        // Waiting can span multiple prompts. Record only the first pause
        // boundary and accumulate its duration once when the session
        // actually resumes.
        if (pause && run.pausedAt == null) {
            run.pausedAt = now
            dirty = true
        } else if (!pause && run.pausedAt != null) {
            run.waited += Math.max(0, now - run.pausedAt)
            delete run.pausedAt
            dirty = true
        }
        // Shift only the display row's start to exclude closed waits. The
        // original start remains available to distinguish a new run on
        // the next refresh.
        row.started = run.start + run.waited
        if (run.pausedAt != null) row.pausedMs = Math.max(0, run.pausedAt - row.started)
    }
    return { apply, save, remove, resumeStart }
}
