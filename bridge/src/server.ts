import http from 'node:http'
import { timingSafeEqual, createHash } from 'node:crypto'
import type { Config } from './config.js'
import { OrcaError, makeEnvelope } from './orca-rpc.js'
import { toStatus, pendingPrompt, lastMessage, fenceOf, withPrompt, type Status } from './model.js'

export type Rpc = { call<T = unknown>(method: string, params?: unknown): Promise<T> }

class HttpError extends Error {
  constructor(public status: number, public code: string) { super(code) }
}

const STATUS_CACHE_MS = 1000
/** Prompt lookups only enrich the board: a slow one must not push /status past the plugin's 15 s deadline. */
const PROMPT_LOOKUP_MS = 3000
/** Orca's refusals that mean the prompt moved on since we read it. */
const STALE_CODES = new Set(['agent_session_item_revision_stale', 'agent_session_already_resolved', 'agent_session_stale_fence'])
const MAX_BODY = 16 * 1024

// Compare digests so token length never leaks and timingSafeEqual always gets equal lengths.
const digest = (s: string) => createHash('sha256').update(s).digest()
const tokenOk = (header: string | undefined, token: string) => {
  const m = /^Bearer (.+)$/.exec(header ?? '')
  return !!m && timingSafeEqual(digest(m[1]), digest(token))
}

function readJson(req: http.IncomingMessage): Promise<any> {
  return new Promise((resolve, reject) => {
    let size = 0
    const chunks: Buffer[] = []
    req.on('data', c => {
      size += c.length
      if (size > MAX_BODY) { reject(new HttpError(413, 'too_large')); req.destroy(); return }
      chunks.push(c)
    })
    req.on('end', () => {
      try { resolve(JSON.parse(Buffer.concat(chunks).toString('utf8') || '{}')) } catch { reject(new HttpError(400, 'bad_json')) }
    })
    req.on('error', reject)
  })
}

function sessionParam(raw: string): string {
  try { return decodeURIComponent(raw) } catch { throw new HttpError(400, 'bad_path') }
}

export function createServer(deps: { rpc: Rpc; config: Config; now?: () => number; promptLookupMs?: number }): http.Server {
  const { rpc, config } = deps
  const now = deps.now ?? Date.now
  let cache: { at: number; status: Status } | null = null

  const history = (sessionId: string) => rpc.call('agentSession.history', { sessionId, direction: 'tail', limit: 50 })

  // Callers share a read in flight, so a slow Orca is not asked again on every poll.
  let reading: Promise<Status> | null = null
  const lookups = new Map<string, Promise<unknown>>()
  /** After an answer: also disowns reads that began before it, which would show the answered prompt again. */
  const forget = () => { cache = null; reading = null; lookups.clear() }

  function lookup(id: string): Promise<unknown> {
    const running = lookups.get(id)
    if (running) return running
    const run = history(id).finally(() => { if (lookups.get(id) === run) lookups.delete(id) })
    lookups.set(id, run)
    return run
  }

  async function status(): Promise<Status> {
    if (cache && Date.now() - cache.at < STATUS_CACHE_MS) return cache.status
    if (reading) return reading
    const run: Promise<Status> = readStatus().then(
      s => { if (reading === run) { cache = { at: Date.now(), status: s }; reading = null } return s },
      e => { if (reading === run) reading = null; throw e })
    reading = run
    return run
  }

  async function readStatus(): Promise<Status> {
    const s = toStatus(await rpc.call('worktree.ps', {}), now())
    // Needs-you rows are few: read their open prompt so the board says what is asked.
    s.items = await Promise.all(s.items.map(async it => {
      if (it.state !== 'blocked' && it.state !== 'waiting') return it
      let timer: NodeJS.Timeout | undefined
      const late = new Promise<null>(resolve => { timer = setTimeout(() => resolve(null), deps.promptLookupMs ?? PROMPT_LOOKUP_MS) })
      try { return withPrompt(it, pendingPrompt(await Promise.race([lookup(it.id), late]))) } catch { return it } finally { clearTimeout(timer) }
    }))
    return s
  }

  async function item(id: string) {
    const h = await history(id)
    return { prompt: pendingPrompt(h), message: lastMessage(h) }
  }

  async function answer(id: string, body: any) {
    const { itemId, revision, optionId } = body ?? {}
    if (typeof itemId !== 'string' || typeof optionId !== 'string' || !Number.isFinite(revision)) throw new HttpError(400, 'bad_request')
    const h = await history(id)
    const p = pendingPrompt(h, itemId) // by id: a newer prompt must not make this one look answered
    if (!p || p.revision !== revision) throw new HttpError(409, 'stale')
    if (p.readOnly) throw new HttpError(403, 'permanent_option')
    const opt = p.options.find(o => o.id === optionId)
    if (!opt) throw new HttpError(400, 'unknown_option')
    if (opt.phoneOnly) throw new HttpError(403, 'permanent_option')

    const fields: Record<string, unknown> =
      p.kind === 'question' && p.questionId
        ? { itemId, expectedRevision: revision, answers: [{ questionId: p.questionId, optionIds: [optionId] }] }
        : { itemId, expectedRevision: revision, optionId }
    const [method, fpMethod] = p.kind === 'approval'
      ? ['agentSession.respondToApproval', 'agentSession.respondTo:approval']
      : ['agentSession.respondToQuestion', 'agentSession.respondTo:question']
    try {
      await rpc.call(method, { envelope: makeEnvelope(fpMethod, id, fenceOf(h), fields), ...fields })
    } catch (e) {
      if (e instanceof OrcaError && e.orcaCode && STALE_CODES.has(e.orcaCode)) throw new HttpError(409, 'stale')
      // The request reached Orca but no reply came: it may have been applied, so never say "not sent".
      if (e instanceof OrcaError && (e.code === 'timeout' || e.code === 'no_reply')) { forget(); throw new HttpError(504, 'answer_unknown') }
      throw e
    }
    forget()
    return { ok: true }
  }

  // The bearer token is the access control; allowedOrigins narrows browsers further. Unset, any origin
  // may call (with the token), and each new origin is logged once so it can be copied into the config.
  const seenOrigins = new Set<string>()
  function cors(req: http.IncomingMessage, res: http.ServerResponse) {
    const origin = req.headers.origin
    if (!origin) return
    if (config.allowedOrigins.length && !config.allowedOrigins.includes(origin)) return
    if (!config.allowedOrigins.length && !seenOrigins.has(origin) && seenOrigins.size < 20) {
      seenOrigins.add(origin)
      console.log(`cors: request from origin ${origin} (set allowedOrigins in the config to lock it)`)
    }
    res.setHeader('access-control-allow-origin', origin)
    res.setHeader('vary', 'origin')
    res.setHeader('access-control-allow-headers', 'authorization, content-type')
    res.setHeader('access-control-allow-methods', 'GET, POST, OPTIONS')
    res.setHeader('access-control-max-age', '600')
  }

  const send = (res: http.ServerResponse, code: number, body: unknown) => {
    res.writeHead(code, { 'content-type': 'application/json; charset=utf-8', 'cache-control': 'no-store' })
    res.end(JSON.stringify(body))
  }

  return http.createServer(async (req, res) => {
    cors(req, res)
    if (req.method === 'OPTIONS') { res.writeHead(204); res.end(); return }
    try {
      if (!tokenOk(req.headers.authorization, config.token)) throw new HttpError(401, 'unauthorized')
      const url = new URL(req.url ?? '/', 'http://x')
      const m = /^\/items\/([^/]+)(\/answer)?$/.exec(url.pathname)
      if (req.method === 'GET' && url.pathname === '/status') return send(res, 200, await status())
      if (m && req.method === 'GET' && !m[2]) return send(res, 200, await item(sessionParam(m[1])))
      if (m && req.method === 'POST' && m[2]) return send(res, 200, await answer(sessionParam(m[1]), await readJson(req)))
      throw new HttpError(404, 'not_found')
    } catch (e) {
      if (e instanceof HttpError) return send(res, e.status, { error: e.code })
      if (e instanceof OrcaError) {
        if (e.code !== 'rpc') return send(res, 503, { error: 'orca_unavailable' })
        console.error(`orca rpc error: ${e.orcaCode ?? ''} ${e.message}`)
        return send(res, 502, { error: 'orca_error' })
      }
      console.error('bridge error:', (e as Error)?.message)
      return send(res, 500, { error: 'internal' })
    }
  })
}
