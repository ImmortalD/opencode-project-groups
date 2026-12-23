import { inferSidebarWidth, chooseSidebarModel } from './geometry'
// 旧宿主缺少 Layout.Bounds：用审查区最小宽度和缩放后的聊天区下限反推侧栏。
const MIN_REVIEW = 320,
    MIN_CHAT = 400
// 远大于窗口的值会被宿主限制到最大可用宽度，测完立即恢复。
const MAX_PROBE = 1e9
// 拖动产生的是临时宽度，等待 350 ms 再按松手后的准确值校准。
const SETTLE_SECONDS = 0.35
export function legacyMeasure(layout: LayoutService, redraw: () => void) {
    // The sidebar belongs to this window; the chat split belongs to this session.
    // Never reuse a split persisted by another window or a previous launch.
    let sidebarEstimate: number | null = null,
        sidebarModel: { chatWidth: number; resized: boolean } | null = null,
        measuredSession: string | null = null
    let sidebarModelWidth: number | null = null
    let probeDone = false,
        probeStage: 'forcing' | 'restoring' | null = null,
        probeOldRaw = 0,
        probeWait = false,
        probeRetries = 0,
        probeWidth: number | null = null,
        probeChat = MIN_CHAT
    let measuredFloor = false,
        trackingFloor = false
    let reviewActive = false,
        reviewRaw: number | null = null,
        reviewWidth: number | null = null,
        reviewPending = false
    let lastSideRaw: number | null = null,
        sideSettled = true,
        settleSeq = 0,
        settleTimer: TaskHandle | null = null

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
    function probeSidebar(hostWidth: number, raw: number) {
        if (probeStage === 'forcing') {
            const liveReview = reviewActive && sidebarEstimate != null
            if (!probeWait && !(liveReview && raw !== probeOldRaw && raw !== MIN_REVIEW)) return sidebarEstimate
            // A live drag reports 32 px buckets. Track them, but wait for the
            // exact release value before deriving the restored chat width.
            if (trackingFloor && (!liveReview || raw % 32 === 0)) {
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
            const forcedRaw = changed ? raw : probeOldRaw
            const width = inferSidebarWidth(hostWidth, forcedRaw, null, true, MIN_CHAT, true)
            if (width == null) {
                probeDone = true
                probeStage = null
                measuredFloor = trackingFloor
                try {
                    layout.ResizeSide?.(probeOldRaw)
                } catch {}
                return sidebarEstimate
            }
            probeWidth = width
            probeChat = changed ? Math.round((MIN_CHAT + forcedRaw - probeOldRaw) * 100) / 100 : MIN_CHAT
            if (!liveReview) sidebarEstimate = width
            probeStage = 'restoring'
            probeWait = false
            probeRetries = 0
            try {
                layout.ResizeSide?.(probeOldRaw)
            } catch {}
            task.delay(0.06, () => {
                probeWait = true
                redraw()
            })
            return sidebarEstimate
        }
        if (probeStage === 'restoring') {
            if (!probeWait) return sidebarEstimate
            if (Math.abs(raw - probeOldRaw) > 0.06 && probeRetries < 4) {
                probeRetries++
                probeWait = false
                task.delay(0.06, () => {
                    probeWait = true
                    redraw()
                })
                return sidebarEstimate
            }
            probeDone = true
            probeStage = null
            sidebarModel = { chatWidth: probeChat, resized: true }
            sidebarModelWidth = hostWidth
            sidebarEstimate = probeWidth ?? sidebarEstimate
            lastSideRaw = null
            sideSettled = true
            measuredFloor = raw <= MIN_REVIEW + 0.06
            if (reviewActive) {
                reviewRaw = raw
                reviewWidth = hostWidth
                return sidebarEstimate
            }
            return measuredFloor ? sidebarEstimate : normalMeasure(hostWidth, raw)
        }
        // At the MIN_REVIEW px minimum, many sidebar widths give the same SideWidth.
        // Leave subpixel headroom so the next right drag emits a width change.
        trackingFloor = raw === MIN_REVIEW
        if (trackingFloor) lastSideRaw = raw
        probeOldRaw = trackingFloor ? MIN_REVIEW + 0.25 : raw
        probeStage = 'forcing'
        probeWait = false
        probeRetries = 0
        try {
            layout.ResizeSide?.(MAX_PROBE)
        } catch {}
        task.delay(0.06, () => {
            probeWait = true
            redraw()
        })
        return sidebarEstimate
    }
    function measureSidebar(hostWidth: number, raw: number, session: string, sideOpen?: boolean) {
        if (!(raw > 0)) return sidebarEstimate
        const closing = reviewActive && !sideOpen && !probeStage
        reviewActive = !!sideOpen
        if (closing || measuredSession !== session) {
            reviewRaw = null
            reviewPending = false
            measuredSession = session
            measuredFloor = false
            lastSideRaw = null
            sideSettled = true
            probeStage = null
            if (sidebarEstimate != null && raw !== MIN_REVIEW) {
                const chatWidth = hostWidth - sidebarEstimate - 24 - raw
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
        // Both dividers can produce the same SideWidth. Keep the confirmed
        // anchor until a fresh measurement separates the two after release.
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
            if (reviewPending && sideSettled) {
                reviewPending = false
                return probeSidebar(hostWidth, raw)
            }
            return sidebarEstimate
        }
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
