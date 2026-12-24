export type AgentState = 'blocked' | 'waiting' | 'working' | 'done'
export type StatusItem = { id: string; state: AgentState; title: string; workspace: string; summary: string; unread: boolean; updatedAt: number; since: number; prompt?: 'approval' | 'question' }
export type Status = { counts: Record<AgentState, number>; items: StatusItem[] }
export type PromptOption = { id: string; label: string; phoneOnly: boolean }
export type PendingPrompt = {
  kind: 'approval' | 'question'
  itemId: string
  revision: number
  text: string
  options: PromptOption[]
  readOnly: boolean
}
export type ItemDetail = { prompt: PendingPrompt | null; message: string }
export type Answer = { itemId: string; revision: number; optionId: string }
export type Result<T> = { ok: true; data: T } | { ok: false; error: string }

/** A request that never settles would freeze the board, so each one is cut off. The bridge itself
 * waits up to 10 s per Orca call, and an answer takes two calls. */
export const GET_TIMEOUT_MS = 15_000
export const POST_TIMEOUT_MS = 25_000

type FetchFn = (url: string, init: any) => Promise<Response>

export class BridgeApi {
  private origin: string

  constructor(origin: string, private token: string, private fetchFn: FetchFn = (u, i) => fetch(u, i)) {
    this.origin = origin.replace(/\/+$/, '')
  }

  status() { return this.req<Status>('GET', '/status') }
  item(id: string) { return this.req<ItemDetail>('GET', `/items/${encodeURIComponent(id)}`) }
  answer(id: string, a: Answer) { return this.req<{ ok: true }>('POST', `/items/${encodeURIComponent(id)}/answer`, a) }

  private async req<T>(method: string, path: string, body?: unknown): Promise<Result<T>> {
    // Without the bridge's own reply a sent answer may still have been applied: never call that "not sent".
    const lost = (error: string): Result<T> => ({ ok: false, error: method === 'POST' ? 'answer_unknown' : error })
    const abort = new AbortController()
    const timer = setTimeout(() => abort.abort(), method === 'POST' ? POST_TIMEOUT_MS : GET_TIMEOUT_MS)
    try {
      const r = await this.fetchFn(this.origin + path, {
        method,
        headers: { authorization: `Bearer ${this.token}`, ...(body ? { 'content-type': 'application/json' } : {}) },
        body: body ? JSON.stringify(body) : undefined,
        signal: abort.signal,
      })
      let data: any = null
      try { data = await r.json() } catch { /* non-JSON reply */ }
      if (abort.signal.aborted) return lost('network')
      if (r.ok && data) return { ok: true, data: data as T }
      return typeof data?.error === 'string' ? { ok: false, error: data.error } : lost(`http_${r.status}`)
    } catch {
      return lost('network')
    } finally {
      clearTimeout(timer)
    }
  }
}
