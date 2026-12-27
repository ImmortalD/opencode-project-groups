import { sessionKey } from '../core/keys'
import type { SessionRow } from '../types/types'
import { waiting } from '../core/status'

// 子代理的请求只向上汇总提示。沿父链查找，兼容多层代理和未在窗口打开的子会话。
export function waitingParents(rows: Map<string, SessionRow>, requests: Map<string, Set<string>>) {
    const parents = new Set<string>()
    for (const row of rows.values()) {
        if (!waiting(row.status) && !requests.has(row.id)) continue
        let parent = row.parentId
        while (parent && !parents.has(parent)) {
            parents.add(parent)
            parent = rows.get(parent)?.parentId
        }
    }
    return parents
}

interface Run {
    key: string
    start: number
    waited: number
    pausedAt?: number
    finished?: number
}

// 仅保存时间边界，秒数由当前时间推导。已完成的等待记录用于校准未读耗时。
const MAX_FINISHED = 100
export function runTimers(ctx: WindowContext) {
    const store = ctx.GetService('Store')?.Value<Run[]>('timers', [])
    const runs = new Map<string, Run>()
    let dirty = false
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
    if (store) {
        restore(store.Get())
        store.Changed.Connect(restore)
    }
    // 重启后宿主列表可能比 API 先报告 busy；上一轮的 idle 不能覆盖本轮本地起点。
    function resumeStart(key: string, idle?: number) {
        const run = runs.get(key)
        if (run && run.finished == null && run.start > (idle ?? 0)) return run.start
    }
    function remove(key: string) {
        if (runs.delete(key)) dirty = true
    }
    function save() {
        if (!dirty || !store) return
        const finished = Array.from(runs.values()).filter((r) => r.finished != null)
        if (finished.length > MAX_FINISHED) {
            finished.sort((a, b) => b.finished! - a.finished!)
            for (const r of finished.slice(MAX_FINISHED)) runs.delete(r.key)
        }
        try {
            store.Set(Array.from(runs.values(), (r) => ({ ...r })))
            dirty = false
        } catch {
            // 存储暂时不可写时仍可在当前窗口继续计时，下次同步重试。
        }
    }
    function apply(row: SessionRow, pause: boolean, now: number) {
        const key = sessionKey(row.serverId, row.id)
        let run = runs.get(key)
        if (!row.busy) {
            if (!run) return
            if (row.started != null && row.started !== run.start) {
                remove(key)
                return
            }
            const end = row.idle != null && row.idle >= run.start ? row.idle : run.finished ?? now
            if (run.pausedAt != null) {
                run.waited += Math.max(0, end - run.pausedAt)
                delete run.pausedAt
            }
            if (!run.waited) return remove(key)
            if (run.finished !== end) {
                run.finished = end
                dirty = true
            }
            row.duration = Math.max(0, end - run.start - run.waited)
            return
        }
        // 服务端 busy 时间标识一轮执行。首次加载未拿到它时，优先沿用已保存的起点。
        const start = row.started ?? resumeStart(key, row.idle) ?? now
        if (!run || run.start !== start || run.finished != null) {
            run = { key, start, waited: 0 }
            runs.set(key, run)
            dirty = true
        }
        if (pause && run.pausedAt == null) {
            run.pausedAt = now
            dirty = true
        } else if (!pause && run.pausedAt != null) {
            run.waited += Math.max(0, now - run.pausedAt)
            delete run.pausedAt
            dirty = true
        }
        // 只平移展示行的起点，宿主的原始时间仍用于判断新一轮任务。
        row.started = run.start + run.waited
        if (run.pausedAt != null) row.pausedMs = Math.max(0, run.pausedAt - row.started)
    }
    return { apply, save, remove, resumeStart }
}
