import { inferSidebarWidth, chooseSidebarModel } from './geometry'
import { MIN_CHAT, MIN_REVIEW, RESIZE_BUCKET, SPLIT_INSETS, WIDTH_EPSILON } from './constants'

// Probe only when neither layout bounds nor a measured section
// width is available. Timeout values are seconds; geometric
// tolerances are logical pixels.
const PROBE_DELAY = 0.06
const MAX_RETRIES = 4
const REVIEW_HEADROOM = 0.25

// An oversized request makes Desktop clamp the review pane to its
// maximum. Restore the old width as soon as the constrained
// reading is available.
const MAX_PROBE = 1e9

// Drag samples are provisional. Wait 350 ms for a precise
// post-release reading before recalibrating the split.
const SETTLE_SECONDS = 0.35
export function legacyMeasure(layout: LayoutService, redraw: () => void) {
    // Sidebar width belongs to the window. The chat split belongs to
    // the session, so only the sidebar estimate can safely survive
    // a route change.
    let sidebarEstimate: number | null = null,
        sidebarModel: { chatWidth: number; resized: boolean } | null = null,
        measuredSession: string | null = null
    let sidebarModelWidth: number | null = null
    // A probe spans multiple renders: first force chat to its minimum
    // width, then restore the review pane. Keep the original reading
    // until restoration has been checked.
    let probeDone = false,
        probeStage: 'forcing' | 'restoring' | null = null,
        probeOldRaw = 0,
        probeWait = false,
        probeRetries = 0,
        probeWidth: number | null = null,
        probeChat = MIN_CHAT
    // At minimum review width the same reading can represent many
    // different sidebar positions. Remember a completed measurement to
    // avoid repeatedly moving the split.
    let measuredFloor = false,
        trackingFloor = false
    let reviewActive = false,
        reviewRaw: number | null = null,
        reviewWidth: number | null = null,
        reviewPending = false
    // Each change starts a new settling period. The sequence number
    // protects against an older callback that was already queued when
    // cancellation was requested.
    let lastSideRaw: number | null = null,
        sideSettled = true,
        settleSeq = 0,
        settleTimer: TaskHandle | null = null

    function resizeSide(width: number) {
        try {
            layout.ResizeSide?.(width)
        } catch {
            // Some hosts reject resize requests during a drag. Treat the next
            // observed width as authoritative even when the request appeared
            // to succeed.
        }
    }

    // ResizeSide can return before the layout has changed. Wait for a
    // new render instead of reading the old geometry synchronously.
    function scheduleProbe() {
        probeWait = false
        task.delay(PROBE_DELAY, () => {
            probeWait = true
            redraw()
        })
    }

    // Repeated frames with the same width should not restart the
    // settling timer. Only a new reading provides evidence of
    // continued movement.
    function noteSideRaw(raw: number) {
        if (lastSideRaw == null) {
            lastSideRaw = raw
            return
        }
        if (raw === lastSideRaw) return
        lastSideRaw = raw
        sideSettled = false
        const token = ++settleSeq
        settleTimer?.cancel?.()
        settleTimer = task.delay(SETTLE_SECONDS, () => {
            if (token !== settleSeq) return
            settleTimer = null
            sideSettled = true
            redraw()
        })
    }

    // Use the passive split model whenever possible. A temporary
    // reading with no valid inverse must leave the last usable sidebar
    // position intact.
    function normalMeasure(hostWidth: number, raw: number) {
        noteSideRaw(raw)
        if (!sidebarModel || sidebarModelWidth !== hostWidth) {
            if (!sidebarModel) {
                const chosen = chooseSidebarModel(hostWidth, raw, sidebarEstimate)
                if (chosen) {
                    sidebarModel = { chatWidth: chosen.chatWidth, resized: chosen.resized }
                    if (sideSettled) sidebarEstimate = chosen.width
                }
            }
            sidebarModelWidth = hostWidth
        }
        // Re-evaluate the model against the current window width. Pass the
        // settling state through so the inverse calculation can distinguish
        // drag buckets from exact readings.
        if (sidebarModel) {
            const next = inferSidebarWidth(
                hostWidth,
                raw,
                sidebarEstimate,
                sideSettled,
                sidebarModel.chatWidth,
                sidebarModel.resized,
            )
            if (next != null) sidebarEstimate = next
        }
        return sidebarEstimate
    }

    // Advance a single stage per layout observation. Returning the last
    // estimate keeps the rail stable while Desktop applies a requested width.
    function probeSidebar(hostWidth: number, raw: number) {
        if (probeStage === 'forcing') {
            const liveReview = reviewActive && sidebarEstimate != null
            if (!probeWait && !(liveReview && raw !== probeOldRaw && raw !== MIN_REVIEW)) return sidebarEstimate
            // Track only coarse widths during a drag. The original chat width
            // can be reconstructed reliably only after a precise reading arrives.
            if (trackingFloor && (!liveReview || raw % RESIZE_BUCKET === 0)) {
                noteSideRaw(raw)
                if (!sideSettled) {
                    if (!reviewActive)
                        sidebarEstimate =
                            inferSidebarWidth(hostWidth, raw, sidebarEstimate, false, MIN_CHAT, true) ??
                            sidebarEstimate
                    return sidebarEstimate
                }
            }
            const changed = raw !== probeOldRaw
            // Desktop can ignore ResizeSide while the right divider is held and
            // keep reporting the same 32 px bucket. A pause does not prove chat
            // reached its 400 px minimum.
            if (liveReview && !changed && raw % RESIZE_BUCKET === 0) {
                probeStage = null
                return sidebarEstimate
            }
            // At maximum review width the chat width is known. Solve for the
            // sidebar without bias from the previous estimate, then use the
            // change in review width to reconstruct the old split.
            const forcedRaw = changed ? raw : probeOldRaw
            const width = inferSidebarWidth(hostWidth, forcedRaw, null, true, MIN_CHAT, true)
            // An impossible result still needs cleanup. Restore the original
            // review width and leave the last usable estimate in place.
            if (width == null) {
                probeDone = true
                probeStage = null
                measuredFloor = trackingFloor
                resizeSide(probeOldRaw)
                return sidebarEstimate
            }
            probeWidth = width
            probeChat = changed ? Math.round((MIN_CHAT + forcedRaw - probeOldRaw) * 100) / 100 : MIN_CHAT
            if (!liveReview) sidebarEstimate = width
            probeStage = 'restoring'
            probeRetries = 0
            resizeSide(probeOldRaw)
            scheduleProbe()
            return sidebarEstimate
        }
        // Restoration can take several layout passes. Bound the retries so
        // a rejected request cannot keep the window redrawing indefinitely.
        if (probeStage === 'restoring') {
            if (!probeWait) return sidebarEstimate
            const restored = Math.abs(raw - probeOldRaw) <= WIDTH_EPSILON
            if (!restored && probeRetries < MAX_RETRIES) {
                probeRetries++
                scheduleProbe()
                return sidebarEstimate
            }
            probeDone = true
            probeStage = null
            // The divider moved again during measurement. Discard the stale
            // result and start a fresh settling period from the new reading.
            if (reviewActive && sidebarEstimate != null && !restored) {
                reviewRaw = raw
                reviewPending = true
                lastSideRaw = probeOldRaw
                noteSideRaw(raw)
                return sidebarEstimate
            }
            // Commit the measured sidebar and reconstructed chat width
            // together. Combining the new estimate with the previous split
            // would make the next passive reading jump.
            sidebarModel = { chatWidth: probeChat, resized: true }
            sidebarModelWidth = hostWidth
            sidebarEstimate = probeWidth ?? sidebarEstimate
            lastSideRaw = null
            sideSettled = true
            measuredFloor = raw <= MIN_REVIEW + WIDTH_EPSILON
            if (reviewActive) {
                reviewRaw = raw
                reviewWidth = hostWidth
                return sidebarEstimate
            }
            return measuredFloor ? sidebarEstimate : normalMeasure(hostWidth, raw)
        }
        // Leave a subpixel margin at the review minimum so the next
        // rightward drag still produces a measurable width change.
        trackingFloor = raw === MIN_REVIEW
        if (trackingFloor) lastSideRaw = raw
        probeOldRaw = trackingFloor ? MIN_REVIEW + REVIEW_HEADROOM : raw
        probeStage = 'forcing'
        probeRetries = 0
        resizeSide(MAX_PROBE)
        scheduleProbe()
        return sidebarEstimate
    }

    // This is the entry point for each overlay render. A transient zero
    // can occur while changing routes, so retain the last estimate
    // until usable dimensions return.
    function measureSidebar(hostWidth: number, raw: number, session: string, sideOpen?: boolean) {
        if (!(raw > 0)) return sidebarEstimate
        const closing = reviewActive && !sideOpen && !probeStage
        reviewActive = !!sideOpen
        // Closing review or switching conversations invalidates the
        // previous split. Reset the drag history before interpreting the
        // new session's first reading.
        if (closing || measuredSession !== session) {
            reviewRaw = null
            reviewPending = false
            measuredSession = session
            measuredFloor = false
            lastSideRaw = null
            sideSettled = true
            probeStage = null
            // Away from the review minimum, a known sidebar width leaves only
            // the chat width unknown. Recover it directly without disturbing
            // either divider.
            if (sidebarEstimate != null && raw !== MIN_REVIEW) {
                const chatWidth = hostWidth - sidebarEstimate - SPLIT_INSETS - raw
                sidebarModel = { chatWidth: Math.max(MIN_CHAT, chatWidth), resized: true }
                sidebarModelWidth = hostWidth
                if (reviewActive) {
                    reviewRaw = raw
                    reviewWidth = hostWidth
                }
                return sidebarEstimate
            }
        }
        if (probeStage) return probeSidebar(hostWidth, raw)
        // Both dividers can change SideWidth. Hold the last confirmed rail
        // position until a fresh measurement can distinguish which divider moved.
        if (reviewActive && sidebarEstimate != null && typeof layout.ResizeSide === 'function') {
            if (reviewRaw === null) {
                reviewRaw = lastSideRaw ?? raw
                reviewWidth = sidebarModelWidth ?? hostWidth
            }
            if (raw !== reviewRaw || hostWidth !== reviewWidth) {
                lastSideRaw = reviewRaw
                reviewRaw = raw
                reviewWidth = hostWidth
                noteSideRaw(raw)
                reviewPending = true
            }
            // Wait for the last drag sample to settle before issuing another
            // resize request. A probe during a live drag could interfere with
            // the user's gesture.
            if (reviewPending && sideSettled) {
                reviewPending = false
                return probeSidebar(hostWidth, raw)
            }
            return sidebarEstimate
        }
        // At the minimum width passive inference is ambiguous. Reuse a
        // completed floor measurement until the width leaves that limit.
        if (raw !== MIN_REVIEW) measuredFloor = false
        if (raw === MIN_REVIEW && typeof layout.ResizeSide === 'function' && !sideOpen) {
            if (measuredFloor) return sidebarEstimate
            return probeSidebar(hostWidth, raw)
        }
        if (!probeDone && !sidebarModel && typeof layout.ResizeSide === 'function')
            return probeSidebar(hostWidth, raw)
        return normalMeasure(hostWidth, raw)
    }

    return { measureSidebar, isProbing: () => !!probeStage && !trackingFloor }
}
