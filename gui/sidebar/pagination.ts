import type { Preferences } from '../types/types'
import { GROUP } from '../constants/groups'
import { isProjectKey, orderGroup } from '../core/keys'

type Limits = Record<string, number>

export function paginationTracker() {
    let previous: Preferences | undefined
    let server: string | null | undefined
    const signatures: Record<string, string> = {}
    return (preferences: Preferences, current: string | null, expanded: Limits, beforeBatch?: Limits) => {
        // Store 以新对象发布配置。计时器和拖动产生的重绘无需重新序列化所有分组。
        if (previous === preferences && server === current) return
        previous = preferences
        server = current
        const manualGroups = new Set(Object.keys(preferences.orders).map(orderGroup))
        for (const key of preferences.order) {
            const signature = JSON.stringify([server, preferences.config[key], manualGroups.has(key)])
            if (signatures[key] === signature) continue
            signatures[key] = signature
            // 同时清理批量模式入口保存的页数，防止退出时恢复已失效的分页。
            for (const limits of beforeBatch ? [expanded, beforeBatch] : [expanded]) {
                for (const id of Object.keys(limits))
                    if (id === key || (key === GROUP.PROJECTS && isProjectKey(id))) delete limits[id]
            }
        }
    }
}
