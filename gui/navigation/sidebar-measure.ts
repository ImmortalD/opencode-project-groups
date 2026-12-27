import { inferSidebarWidth, chooseSidebarModel } from './geometry'
import { MIN_CHAT, MIN_REVIEW, RESIZE_BUCKET, SPLIT_INSETS, WIDTH_EPSILON } from './constants'
// 仅在宿主没有边界接口且侧栏未上报宽度时探测。时间单位为秒，与像素容差无关。
const PROBE_DELAY = 0.06
const MAX_RETRIES = 4
const REVIEW_HEADROOM = 0.25
// 远大于窗口的值会被宿主限制到最大可用宽度，测完立即恢复。
const MAX_PROBE = 1e9
// 拖动产生的是临时宽度，等待 350 ms 再按松手后的准确值校准。
const SETTLE_SECONDS = 0.35
export function legacyMeasure(layout: LayoutService, redraw: () => void) {
    // 侧栏宽度属于窗口，分屏比例属于会话；切换会话时只能复用前者。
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

    function resizeSide(width: number) {
        try {
            layout.ResizeSide?.(width)
        } catch {
            // 部分宿主在拖动中拒绝调整。下一次读取实际宽度时按未生效处理。
        }
    }
    function scheduleProbe() {
        probeWait = false
        task.delay(PROBE_DELAY, () => {
            probeWait = true
            redraw()
        })
    }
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
            // 拖动中只跟踪分档宽度，松手后才能据精确值推算原来的聊天区宽度。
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
            // 拖动右侧分隔线时，宿主会忽略 ResizeSide 并持续返回同一个
            // 32 px 分档值。停顿不代表松手，不能按聊天区已缩至 400 px 反推左栏。
            if (liveReview && !changed && raw % RESIZE_BUCKET === 0) {
                probeStage = null
                return sidebarEstimate
            }
            const forcedRaw = changed ? raw : probeOldRaw
            const width = inferSidebarWidth(hostWidth, forcedRaw, null, true, MIN_CHAT, true)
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
            // 测量期间又移动了分隔线，丢弃过期结果并按新宽度重新计时。
            if (reviewActive && sidebarEstimate != null && !restored) {
                reviewRaw = raw
                reviewPending = true
                lastSideRaw = probeOldRaw
                noteSideRaw(raw)
                return sidebarEstimate
            }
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
        // 到达审查区下限时保留亚像素余量，让下一次向右拖动仍能产生宽度变化。
        trackingFloor = raw === MIN_REVIEW
        if (trackingFloor) lastSideRaw = raw
        probeOldRaw = trackingFloor ? MIN_REVIEW + REVIEW_HEADROOM : raw
        probeStage = 'forcing'
        probeRetries = 0
        resizeSide(MAX_PROBE)
        scheduleProbe()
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
        // 两处分隔线都能改变 SideWidth，松手重新测量前保留上次确认的位置。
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
