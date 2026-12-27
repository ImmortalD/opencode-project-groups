import { sessionKey } from '../core/keys'
// 「正在输入」状态：只使用宿主官方 API。
// 宿主 Composer 服务只暴露当前活动会话的输入框，没有查询全部会话草稿的接口。
// 插件监听当前活动输入框的实时状态，把“哪些会话有未发送内容”记在自己的 Store 中
// （随插件偏好一起持久化，跨重启保留、跨窗口共享），切换会话时重新校准。

interface InputTarget {
  key: string
  id: string
  draft: boolean
}

// 宿主切换会话与恢复草稿是异步的；延迟均以秒为单位。
const STARTUP_DELAY = 0.2
const RESTORE_DELAY = 0.25
const SUBMIT_DELAY = 0.3
const CALIBRATION_INTERVAL = 30

function connectInput(ctx: WindowContext, invalidate: () => void) {
  const svc = (name: string): any => {
    try {
      return (ctx.GetService as (key: any) => any)(name)
    } catch {
      return undefined
    }
  }
  const composer = svc('Composer')
  const sessions = svc('Sessions')
  const tabs = svc('Tabs')
  const store = (() => {
    try {
      const value = svc('Store')?.Value?.('input', [])
      return value && typeof value.Get === 'function' && typeof value.Set === 'function' ? value : null
    } catch {
      return null
    }
  })()

  const remembered = new Set<string>()
  let written = ''
  let draft = false
  let timer: TaskHandle | null = null

  function load(raw: unknown): Set<string> {
    return new Set(Array.isArray(raw) ? raw.filter((x): x is string => typeof x === 'string' && !!x) : [])
  }

  function replace(next: Set<string>): boolean {
    let changed = next.size !== remembered.size
    if (!changed) for (const key of next) if (!remembered.has(key)) changed = true
    if (!changed) return false
    remembered.clear()
    for (const key of next) remembered.add(key)
    return true
  }

  function persist() {
    if (!store) return
    const list = Array.from(remembered).sort()
    const next = JSON.stringify(list)
    if (next === written) return
    try {
      store.Set(list)
      written = next
    } catch {
      // 保留上次成功写入的签名；暂时无法写入时，仍在本窗口显示当前输入状态。
    }
  }

  if (store) {
    replace(load(store.Get()))
    written = JSON.stringify(Array.from(remembered).sort())
    try {
      store.Changed?.Connect?.((raw: unknown) => {
        const incoming = load(raw)
        const signature = JSON.stringify(Array.from(incoming).sort())
        if (signature === written) return
        written = signature
        if (replace(incoming)) invalidate()
      })
    } catch {}
  }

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

  function composerActive(): boolean {
    if (!composer) return false
    try {
      return typeof composer.Active === 'function' ? composer.Active() !== false : true
    } catch {
      return false
    }
  }

  function readComposer(): boolean {
    if (!composer) return false
    try {
      if (typeof composer.IsEmpty === 'function') return !composer.IsEmpty()
      if (typeof composer.Text === 'function') {
        const text = composer.Text()
        return typeof text === 'string' && text.trim().length > 0
      }
      return false
    } catch {
      return false
    }
  }

  function activeTab(): any {
    try {
      const list = tabs?.List?.()
      return Array.isArray(list) ? list.find((tab: any) => tab?.active) : undefined
    } catch {
      return undefined
    }
  }

  function target(): InputTarget | null {
    const tab = activeTab()
    if (tab?.kind === 'draft') return { key: '', id: '', draft: true }
    let routed: any
    try {
      routed = sessions?.Routed?.()
    } catch {}
    if (routed?.id) {
      const serverId = routed.serverId ?? tab?.server ?? ''
      return { key: sessionKey(serverId, routed.id), id: routed.id, draft: false }
    }
    if (tab?.kind === 'session' && tab.sessionId) {
      return { key: sessionKey(tab.server ?? '', tab.sessionId), id: tab.sessionId, draft: false }
    }
    return null
  }

  function flipDraft(next: boolean) {
    if (draft === next) return
    draft = next
    invalidate()
  }

  // strong=true 表示来自输入事件或二次校准的空值可以清掉记录；
  // 切会话后的首次校准读到空值时，草稿可能还没载入，先保留记录稍后再确认。
  function syncActive(strong = false) {
    if (!composer) return
    const active = composerActive()
    const cur = target()
    if (cur?.draft) {
      flipDraft(active && readComposer())
      return
    }
    if (!active || !cur) {
      flipDraft(false)
      return
    }
    flipDraft(false)
    if (readComposer()) mark(cur.key, true)
    else if (strong) mark(cur.key, false)
  }

  function scheduleSync(seconds: number, strong: boolean) {
    if (typeof task === 'undefined' || !task?.delay) {
      syncActive(strong)
      return
    }
    task.delay(seconds, () => syncActive(strong))
  }

  function calibrate() {
    scheduleSync(0, false)
    scheduleSync(RESTORE_DELAY, true)
  }

  function connect(signal: any, fn: (...args: any[]) => void) {
    try {
      signal?.Connect?.(fn)
    } catch {}
  }

  connect(composer?.TextChanged, () => syncActive(true))
  connect(composer?.Submitted, () => {
    const cur = target()
    if (cur?.draft) flipDraft(false)
    else if (cur?.key) mark(cur.key, false)
    scheduleSync(SUBMIT_DELAY, true)
  })
  connect(sessions?.RoutedChanged, () => calibrate())
  connect(tabs?.Changed, () => calibrate())

  function cancelTimer() {
    try {
      timer?.cancel?.()
    } catch {}
    timer = null
  }

  function scheduleTimer() {
    if (typeof task === 'undefined' || !task?.delay) return
    timer = task.delay(CALIBRATION_INTERVAL, () => {
      timer = null
      // 定时轻量校准当前会话，避免输入框被插件之外的操作改写后状态停留。
      syncActive(true)
      scheduleTimer()
    })
  }

  function stop() {
    cancelTimer()
  }

  // 启动后延迟做一次弱校准，只补记已有内容，不贸然清除 Store 里保存的记录。
  scheduleSync(STARTUP_DELAY, false)
  scheduleTimer()
  connect(ctx.Disposing, stop)

  return {
    has(serverId: string, id: string) {
      return remembered.has(sessionKey(serverId ?? '', id))
    },
    draftActive() {
      return draft
    },
    stop,
  }
}

export { connectInput }
