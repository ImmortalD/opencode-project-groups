import type { Preferences } from '../types/types'
import { GROUP } from '../constants/groups'
import { isProjectKey, orderGroup } from '../core/keys'

type Limits = Record<string, number>

// Track page limits by list but invalidate them by group. Editing
// Projects affects every project list while changes to Recent leave
// those lists alone.
export function paginationTracker() {
    let previous: Preferences | undefined
    let server: string | null | undefined
    const signatures: Record<string, string> = {}
    return (preferences: Preferences, current: string | null, expanded: Limits, beforeBatch?: Limits) => {
        // Store publishes preferences as new objects. Clock ticks and drag
        // previews can reuse the existing signatures without serializing
        // every group again.
        if (previous === preferences && server === current) return
        previous = preferences
        server = current
        // Track whether manual ordering exists rather than every position.
        // Moving a second row should not collapse a list the user
        // expanded for dragging.
        const manualGroups = new Set(Object.keys(preferences.orders).map(orderGroup))
        for (const key of preferences.order) {
            const signature = JSON.stringify([server, preferences.config[key], manualGroups.has(key)])
            if (signatures[key] === signature) continue
            signatures[key] = signature
            // Clear the pre-batch snapshot too. Otherwise exiting selection
            // could restore page limits invalidated by a settings or server change.
            for (const limits of beforeBatch ? [expanded, beforeBatch] : [expanded]) {
                for (const id of Object.keys(limits))
                    if (id === key || (key === GROUP.PROJECTS && isProjectKey(id))) delete limits[id]
            }
        }
    }
}
