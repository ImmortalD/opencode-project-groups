import { sessionKey } from '../core/keys'
import { tr } from '../i18n/index'

// The user message is the jump target. Keep all reply IDs as
// aliases so scrolling through any part of an answer highlights its
// originating question.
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

// Limit each tooltip excerpt to 220 characters so a long exchange
// leaves the conversation visible.
export const PREVIEW_CHARS = 220

// Walk turns in timeline order. Several assistant messages may
// belong to one question; ignore leading replies when the loaded
// slice begins in the middle of a turn.
function questions(turns: TurnSummary[]) {
    const rows = []
    let last
    for (const t of turns) {
        if (t.role === 'user') {
            last = {
                id: t.messageId,
                ids: [t.messageId],
                // Search needs the entire question. Only its display excerpt is clipped.
                question: String(t.text || ''),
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

// Keep history per server and session. The timeline exposes only
// loaded turns, while the rail also needs earlier questions
// outside that window.
export function questionHistory(server: ServerService, redraw: () => void) {
    const histories = new Map<string, Question[]>(),
        loading = new Set<string>()
    function loadHistory(s: Session, force = false) {
        const hkey = sessionKey(s.serverId, s.id)
        // Route changes and redraws can ask for the same history while a
        // page is in flight. A forced refresh bypasses cached data but
        // still shares the outstanding request.
        if (loading.has(hkey)) return
        const old = histories.get(hkey)
        if (old && !force) return
        loading.add(hkey)
        task.spawn(async () => {
            try {
                if (server.IsLive && !server.IsLive()) throw Error('offline')
                const path = '/api/session/' + server.EncodeUri(s.id) + '/message'
                // These pages contain only user messages. Preserve answer previews
                // from earlier turns when refreshing the question list.
                const previous = new Map((old || []).map((r) => [r.id, r.answer]))
                const rows = [],
                    seen = new Set()
                // Track message IDs and cursors separately. Overlapping pages can
                // contain valid new questions even when their first rows have
                // already been seen.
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
                            question: String(m.text || ''),
                            timestamp: m.time?.created || 0,
                            answer: previous.get(m.id) || '',
                        })
                    }
                    // Follow the server's cursor until the stream ends or repeats. A
                    // fixed page limit would silently remove navigation targets from
                    // long conversations.
                    const next = res.json?.cursor?.next
                    if (!next || !data.length || cursors.has(next)) break
                    cursors.add(next)
                    url = path + '?limit=100&type=user&cursor=' + server.EncodeUri(next)
                }
                // Publish only a complete page sequence. On failure retain the
                // previous good history and still allow the live timeline to supply
                // recent questions.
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
