import type { Host, Store } from '../types/types'
import { GROUP } from '../constants/groups'
import { sessionKey, projectKey, orderKey } from '../core/keys'
import { groups, decorate, hasProject } from '../core/groups'
import { eligible } from '../core/query'
import { batchRows, isSessionGroup } from './batch-menu'

// 新建标签页时尚无会话 ID。等路由和标签都指向同一会话后，才更新手动排序和分页。
export function draftTracker(
  host: Host,
  store: Store,
  revealDraft: (key: string, index: number, size: number) => void,
) {
  const system = host.svc('System')
  const drafts = new Map<string, { server: string | null; group: string; existing: Set<string> }>(),
    tabs = host.svc('Tabs')
  function trackDraft(s?: Session | null) {
    if (!drafts.size) return
    const list = tabs.List()
    for (const [id, pending] of drafts) {
      const tab = list.find((t) => t.id === id && t.server === pending.server)
      if (!tab) {
        drafts.delete(id)
        continue
      }
      if (!s || s.serverId !== pending.server || tab.sessionId !== s.id) continue
      drafts.delete(id)
      const p = store.get(),
        orders = { ...p.orders },
        key = sessionKey(s.serverId, s.id)
      if (pending.existing.has(s.id)) continue
      const project = hasProject(s.projectId)
      const lists = project ? [projectKey(s.serverId, s.projectId), GROUP.RECENT] : [GROUP.CHATS]
      const g = groups(decorate(host.snapshot(), p))
      for (const k of lists) {
        const order = orderKey(s.serverId, k)
        const cfg = isSessionGroup(k) ? p.config[k] : p.config.projects
        if (orders[order]) orders[order] = [key, ...orders[order].filter((x) => x !== key)]
        const rows = batchRows(g, k)
        const index = eligible(rows, cfg, system.Now(), false, false, orders[order]).findIndex(
          (x) => x.key === key,
        )
        revealDraft(k, index, cfg.maxRows)
      }
      store.set({ orders })
    }
  }
  return { drafts, tabs, trackDraft }
}
