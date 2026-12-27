import { sessionKey } from '../core/keys'
import { tr } from '../i18n/index'
interface Question {
    id: string
    ids: string[]
    timestamp: number
    question: string
    answer: string
}
interface HistoryPage {
    data?: { id: string; type: string; text?: string; time?: { created?: number } }[]
    cursor?: { next?: string }
}
// 悬停提示中每段最多保留 220 个字符，避免长提问遮住聊天正文。
const PREVIEW_CHARS = 220
function questions(turns: TurnSummary[]) {
    const rows = []
    let last
    for (const t of turns) {
        if (t.role === 'user') {
            last = {
                id: t.messageId,
                ids: [t.messageId],
                question: String(t.text || '').slice(0, PREVIEW_CHARS),
                timestamp: t.timestamp || 0,
                answer: '',
            }
            rows.push(last)
        } else if (last && t.role === 'assistant') {
            last.ids.push(t.messageId)
            last.answer = (last.answer + ' ' + String(t.text || '')).trim().slice(0, PREVIEW_CHARS)
        }
    }
    return rows
}

export function questionHistory(server: ServerService, redraw: () => void) {
    const histories = new Map<string, Question[]>(),
        loading = new Set<string>()
    function loadHistory(s: Session, force = false) {
        const hkey = sessionKey(s.serverId, s.id)
        if (loading.has(hkey)) return
        const old = histories.get(hkey)
        if (old && !force) return
        loading.add(hkey)
        task.spawn(async () => {
            try {
                if (server.IsLive && !server.IsLive()) throw Error('offline')
                const path = '/api/session/' + server.EncodeUri(s.id) + '/message'
                const previous = new Map((old || []).map((r) => [r.id, r.answer]))
                const rows = [],
                    seen = new Set()
                const cursors = new Set()
                let url = path + '?limit=100&order=asc&type=user'
                while (url) {
                    const res = await server.RequestAsync<HistoryPage>('GET', url, undefined, {
                        server: s.serverId,
                    })
                    if (!res.ok) throw Error(res.error || tr('error.questions'))
                    const data = res.json?.data || []
                    for (const m of data) {
                        if (m?.type !== 'user' || !m.id || seen.has(m.id)) continue
                        seen.add(m.id)
                        rows.push({
                            id: m.id,
                            ids: [m.id],
                            question: String(m.text || '').slice(0, PREVIEW_CHARS),
                            timestamp: m.time?.created || 0,
                            answer: previous.get(m.id) || '',
                        })
                    }
                    const next = res.json?.cursor?.next
                    if (!next || !data.length || cursors.has(next)) break
                    cursors.add(next)
                    url = path + '?limit=100&type=user&cursor=' + server.EncodeUri(next)
                }
                histories.set(hkey, rows)
            } catch {
                if (!histories.has(hkey)) histories.set(hkey, [])
            } finally {
                loading.delete(hkey)
                redraw()
            }
        })
    }

    return { histories, loading, loadHistory }
}
export { questions, type Question }
