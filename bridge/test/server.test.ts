import { describe, it, expect, afterEach, vi } from 'vitest'
import type { AddressInfo } from 'node:net'
import { statSync, readFileSync, writeFileSync } from 'node:fs'
import { join } from 'node:path'
import { tempDir } from './tmp.js'
import { createServer } from '../src/server.js'
import { loadConfig, type Config } from '../src/config.js'
import { OrcaError, payloadFingerprint } from '../src/orca-rpc.js'
import ps from './fixtures/ps.json'
import approval from './fixtures/history-approval.json'
import question from './fixtures/history-question.json'
import multi from './fixtures/history-multi.json'

const TOKEN = 'secret-token'
const config: Config = { token: TOKEN, port: 0, allowedOrigins: [] }
type Call = { method: string; params: any }

function stubRpc(handlers: Record<string, (p: any) => unknown>) {
  const calls: Call[] = []
  return {
    calls,
    rpc: {
      async call(method: string, params?: any) {
        calls.push({ method, params })
        const h = handlers[method]
        if (!h) throw new OrcaError('rpc', 'no handler')
        return h(params)
      },
    },
  }
}

const open: Array<{ close: () => void }> = []
afterEach(() => { open.splice(0).forEach(s => s.close()) })

async function start(rpc: any, cfg = config, promptLookupMs?: number) {
  const srv = createServer({ rpc, config: cfg, now: () => 1000, promptLookupMs })
  await new Promise<void>(r => srv.listen(0, '127.0.0.1', r))
  open.push(srv)
  const base = `http://127.0.0.1:${(srv.address() as AddressInfo).port}`
  return (path: string, init: RequestInit & { token?: string | null } = {}) => {
    const headers: Record<string, string> = { ...(init.headers as any) }
    if (init.token !== null) headers.authorization = `Bearer ${init.token ?? TOKEN}`
    return fetch(base + path, { ...init, headers })
  }
}

describe('auth', () => {
  it('rejects a missing token', async () => {
    const req = await start(stubRpc({ 'worktree.ps': () => ps }).rpc)
    const r = await req('/status', { token: null })
    expect(r.status).toBe(401)
    expect(await r.json()).toEqual({ error: 'unauthorized' })
  })
  it('guards the item and answer routes before touching Orca', async () => {
    const s = stubRpc({ 'agentSession.history': () => approval, 'agentSession.respondToApproval': () => ({}) })
    const req = await start(s.rpc)
    const body = JSON.stringify({ itemId: 'ap1', revision: 4, optionId: 'allow' })
    for (const token of [null, 'nope']) {
      expect((await req('/items/s-blocked', { token })).status).toBe(401)
      expect((await req('/items/s-blocked/answer', { method: 'POST', body, token })).status).toBe(401)
    }
    expect(s.calls).toEqual([])
  })
  it('rejects a wrong token', async () => {
    const req = await start(stubRpc({ 'worktree.ps': () => ps }).rpc)
    expect((await req('/status', { token: 'nope' })).status).toBe(401)
  })
})

describe('GET /status', () => {
  it('returns counts and items', async () => {
    const req = await start(stubRpc({ 'worktree.ps': () => ps }).rpc)
    const body = await (await req('/status')).json()
    expect(body.counts.blocked).toBe(1)
    expect(body.items[0].id).toBe('s-blocked')
  })
  it('fills needs-you rows with the prompt kind and its text', async () => {
    const req = await start(stubRpc({ 'worktree.ps': () => ps, 'agentSession.history': (p: any) => (p.sessionId === 's-waiting' ? question : approval) }).rpc)
    const body = await (await req('/status')).json()
    expect(body.items[0]).toMatchObject({ id: 's-blocked', prompt: 'approval', summary: 'Run Bash npm run deploy' })
    expect(body.items[1]).toMatchObject({ id: 's-waiting', prompt: 'question', summary: 'Which strategy?' })
    expect(body.items[2].prompt).toBeUndefined()
  })
  it('keeps the plain summary when a prompt lookup fails', async () => {
    const req = await start(stubRpc({ 'worktree.ps': () => ps, 'agentSession.history': () => { throw new OrcaError('timeout', 'x') } }).rpc)
    const body = await (await req('/status')).json()
    expect(body.items[0].summary).toBe('Bash: npm run deploy')
  })
  it('does not wait long for a slow prompt lookup', async () => {
    const srv = createServer({ rpc: stubRpc({ 'worktree.ps': () => ps, 'agentSession.history': () => new Promise(() => {}) }).rpc as any, config, now: () => 1000, promptLookupMs: 20 })
    await new Promise<void>(r => srv.listen(0, '127.0.0.1', r))
    open.push(srv)
    const r = await fetch(`http://127.0.0.1:${(srv.address() as AddressInfo).port}/status`, { headers: { authorization: `Bearer ${TOKEN}` } })
    expect((await r.json()).items[0].summary).toBe('Bash: npm run deploy')
  })
  it('callers at the same time share one read', async () => {
    const s = stubRpc({ 'worktree.ps': () => ps, 'agentSession.history': () => approval })
    const req = await start(s.rpc)
    await Promise.all([req('/status'), req('/status')])
    expect(s.calls.filter(c => c.method === 'worktree.ps')).toHaveLength(1)
  })
  it('does not ask again for a prompt whose lookup is still running', async () => {
    const s = stubRpc({ 'worktree.ps': () => ps, 'agentSession.history': () => new Promise(() => {}) })
    const req = await start(s.rpc, config, 20)
    await req('/status')
    await new Promise(r => setTimeout(r, 1050)) // past the status cache
    await req('/status')
    expect(s.calls.filter(c => c.method === 'worktree.ps')).toHaveLength(2)
    expect(s.calls.filter(c => c.method === 'agentSession.history')).toHaveLength(2) // two waiting rows, once each
  })
  it('asks Orca again after a failed read', async () => {
    let up = false
    const req = await start(stubRpc({ 'worktree.ps': () => { if (up) return ps; throw new OrcaError('unavailable', 'x') } }).rpc)
    expect((await req('/status')).status).toBe(503)
    up = true
    expect((await req('/status')).status).toBe(200)
  })
  it('an unknown worktree.ps shape is an error, not an empty board', async () => {
    for (const reply of [null, { trees: [] }]) {
      const req = await start(stubRpc({ 'worktree.ps': () => reply }).rpc)
      const r = await req('/status')
      expect(r.status).toBe(502)
      expect(await r.json()).toEqual({ error: 'orca_error' })
    }
  })
  it('maps an unreachable Orca to 503 orca_unavailable', async () => {
    const req = await start(stubRpc({ 'worktree.ps': () => { throw new OrcaError('unavailable', 'x') } }).rpc)
    const r = await req('/status')
    expect(r.status).toBe(503)
    expect(await r.json()).toEqual({ error: 'orca_unavailable' })
  })
})

describe('GET /items/:id', () => {
  it('returns the pending prompt', async () => {
    const s = stubRpc({ 'agentSession.history': () => approval })
    const req = await start(s.rpc)
    const body = await (await req('/items/s-blocked')).json()
    expect(body.prompt).toMatchObject({ kind: 'approval', itemId: 'ap1', revision: 4 })
    expect(body.message).toBe('I will deploy now.')
    expect(s.calls[0]).toEqual({ method: 'agentSession.history', params: { sessionId: 's-blocked', direction: 'tail', limit: 50 } })
  })
})

describe('POST /items/:id/answer', () => {
  const post = (req: any, id: string, body: unknown) =>
    req(`/items/${id}/answer`, { method: 'POST', body: JSON.stringify(body), headers: { 'content-type': 'application/json' } })

  it('answers an approval with a valid envelope', async () => {
    const s = stubRpc({ 'agentSession.history': () => approval, 'agentSession.respondToApproval': () => ({ ok: true }) })
    const req = await start(s.rpc)
    const r = await post(req, 's-blocked', { itemId: 'ap1', revision: 4, optionId: 'allow' })
    expect(r.status).toBe(200)
    const call = s.calls.find(c => c.method === 'agentSession.respondToApproval')!
    const { envelope, ...fields } = call.params
    expect(fields).toEqual({ itemId: 'ap1', expectedRevision: 4, optionId: 'allow' })
    expect(envelope.sessionId).toBe('s-blocked')
    expect(envelope.expectedRuntimeFence).toBe(13)
    expect(envelope.payloadFingerprint).toBe(payloadFingerprint('agentSession.respondTo:approval', 's-blocked', fields))
  })

  it('drops the cached status after an answer', async () => {
    const s = stubRpc({ 'worktree.ps': () => ps, 'agentSession.history': () => approval, 'agentSession.respondToApproval': () => ({}) })
    const req = await start(s.rpc)
    await req('/status')
    await post(req, 's-blocked', { itemId: 'ap1', revision: 4, optionId: 'allow' })
    await req('/status')
    expect(s.calls.filter(c => c.method === 'worktree.ps')).toHaveLength(2)
  })

  it('a status read begun before an answer is not cached after it', async () => {
    let release = (_: unknown) => {}
    let first = true
    const s = stubRpc({
      'worktree.ps': () => { if (!first) return ps; first = false; return new Promise(r => { release = r }) },
      'agentSession.history': () => approval, 'agentSession.respondToApproval': () => ({}),
    })
    const req = await start(s.rpc)
    const early = req('/status')
    await vi.waitFor(() => expect(s.calls).toHaveLength(1))
    await post(req, 's-blocked', { itemId: 'ap1', revision: 4, optionId: 'allow' })
    release(ps)
    await early
    await req('/status')
    expect(s.calls.filter(c => c.method === 'worktree.ps')).toHaveLength(2)
  })

  it('answers a single question with optionId', async () => {
    const s = stubRpc({ 'agentSession.history': () => question, 'agentSession.respondToQuestion': () => ({ ok: true }) })
    const req = await start(s.rpc)
    expect((await post(req, 's-waiting', { itemId: 'q1', revision: 2, optionId: 'b' })).status).toBe(200)
    const { envelope, ...fields } = s.calls.find(c => c.method === 'agentSession.respondToQuestion')!.params
    expect(fields).toEqual({ itemId: 'q1', expectedRevision: 2, optionId: 'b' })
    expect(envelope.payloadFingerprint).toBe(payloadFingerprint('agentSession.respondTo:question', 's-waiting', fields))
  })

  it('answers a one-entry questions list with answers', async () => {
    const one = { page: { fence: 3, items: [{ itemId: 'q3', revision: 1, body: { kind: 'question', question: '', options: [],
      questions: [{ id: 'qa', question: 'Pick', multiSelect: false, options: [{ id: 'o1', label: 'One' }] }], resolution: { state: 'pending' } } }] } }
    const s = stubRpc({ 'agentSession.history': () => one, 'agentSession.respondToQuestion': () => ({}) })
    const req = await start(s.rpc)
    expect((await post(req, 's', { itemId: 'q3', revision: 1, optionId: 'o1' })).status).toBe(200)
    const { envelope, ...fields } = s.calls.find(c => c.method === 'agentSession.respondToQuestion')!.params
    expect(fields).toEqual({ itemId: 'q3', expectedRevision: 1, answers: [{ questionId: 'qa', optionIds: ['o1'] }] })
  })

  it('answer with old revision → 409 stale', async () => {
    const s = stubRpc({ 'agentSession.history': () => approval })
    const req = await start(s.rpc)
    const r = await post(req, 's-blocked', { itemId: 'ap1', revision: 3, optionId: 'allow' })
    expect(r.status).toBe(409)
    expect(await r.json()).toEqual({ error: 'stale' })
    expect(s.calls.some(c => c.method.startsWith('agentSession.respondTo'))).toBe(false)
  })

  it('answers an older prompt that is still open while a newer one is pending', async () => {
    const [ap] = approval.page.items.filter(i => i.itemId === 'ap1')
    const two = { page: { ...approval.page, items: [...approval.page.items, { ...ap, itemId: 'ap2', revision: 9 }], actionablePromptIds: ['ap1', 'ap2'] } }
    const s = stubRpc({ 'agentSession.history': () => two, 'agentSession.respondToApproval': () => ({}) })
    const req = await start(s.rpc)
    expect((await post(req, 's-blocked', { itemId: 'ap1', revision: 4, optionId: 'allow' })).status).toBe(200)
    expect(s.calls.at(-1)!.params).toMatchObject({ itemId: 'ap1', expectedRevision: 4 })
    two.page.actionablePromptIds = ['ap2']
    expect((await post(req, 's-blocked', { itemId: 'ap1', revision: 4, optionId: 'allow' })).status).toBe(409)
  })

  it('refuses permanent options with 403', async () => {
    const s = stubRpc({ 'agentSession.history': () => approval })
    const req = await start(s.rpc)
    const r = await post(req, 's-blocked', { itemId: 'ap1', revision: 4, optionId: 'allowForSession' })
    expect(r.status).toBe(403)
    expect(await r.json()).toEqual({ error: 'permanent_option' })
  })

  it('maps Orca stale refusals to 409 stale', async () => {
    for (const code of ['agent_session_item_revision_stale', 'agent_session_already_resolved', 'agent_session_stale_fence']) {
      const s = stubRpc({ 'agentSession.history': () => approval, 'agentSession.respondToApproval': () => { throw new OrcaError('rpc', 'x', code) } })
      const req = await start(s.rpc)
      const r = await post(req, 's-blocked', { itemId: 'ap1', revision: 4, optionId: 'allow' })
      expect(r.status).toBe(409)
      expect(await r.json()).toEqual({ error: 'stale' })
    }
  })

  it.each(['timeout', 'no_reply'] as const)('a respondTo %s is 504 answer_unknown, not "Orca is down"', async code => {
    const s = stubRpc({ 'agentSession.history': () => approval, 'agentSession.respondToApproval': () => { throw new OrcaError(code, 'x') } })
    const req = await start(s.rpc)
    const r = await post(req, 's-blocked', { itemId: 'ap1', revision: 4, optionId: 'allow' })
    expect(r.status).toBe(504)
    expect(await r.json()).toEqual({ error: 'answer_unknown' })
  })

  it('a malformed session id in the path is 400, not 500', async () => {
    const req = await start(stubRpc({}).rpc)
    const r = await req('/items/%E0%A4%A')
    expect(r.status).toBe(400)
    expect(await r.json()).toEqual({ error: 'bad_path' })
  })

  it('refuses read-only prompts with 403', async () => {
    const req = await start(stubRpc({ 'agentSession.history': () => multi }).rpc)
    expect((await post(req, 's', { itemId: 'q2', revision: 1, optionId: '1' })).status).toBe(403)
  })

  it('refuses an option the prompt does not offer', async () => {
    const req = await start(stubRpc({ 'agentSession.history': () => question }).rpc)
    expect((await post(req, 's', { itemId: 'q1', revision: 2, optionId: 'zzz' })).status).toBe(400)
  })
})

describe('CORS', () => {
  it('answers preflight without a token', async () => {
    const req = await start(stubRpc({}).rpc)
    const r = await req('/status', { method: 'OPTIONS', token: null, headers: { origin: 'https://x.example' } })
    expect(r.status).toBe(204)
    expect(r.headers.get('access-control-allow-origin')).toBe('https://x.example')
  })
  it('limits origins when allowedOrigins is set', async () => {
    const req = await start(stubRpc({ 'worktree.ps': () => ps }).rpc, { ...config, allowedOrigins: ['https://ok.example'] })
    const r = await req('/status', { headers: { origin: 'https://bad.example' } })
    expect(r.headers.get('access-control-allow-origin')).toBeNull()
  })
})

describe('loadConfig', () => {
  it('does not quote a broken config: the text may hold the token', () => {
    const p = join(tempDir(), 'config.json')
    writeFileSync(p, `{ "token": "${'k'.repeat(40)}, "port": 1 }`)
    expect(() => loadConfig(p)).toThrow(`config ${p}: not readable as JSON`)
  })
  it('refuses a missing or short token', () => {
    const p = join(tempDir(), 'config.json')
    for (const cfg of [{}, { token: 'x'.repeat(31) }]) {
      writeFileSync(p, JSON.stringify(cfg))
      expect(() => loadConfig(p)).toThrow(/token/)
    }
  })
  it('refuses a mistyped allowedOrigins instead of allowing every origin', () => {
    const p = join(tempDir(), 'config.json')
    writeFileSync(p, JSON.stringify({ token: 'x'.repeat(40), allowedOrigins: 'https://ok.example' }))
    expect(() => loadConfig(p)).toThrow(/allowedOrigins/)
  })
  it('creates a 0600 config with a random 64-hex token on first run', () => {
    const p = join(tempDir(), 'sub', 'config.json')
    const c = loadConfig(p)
    expect(c.token).toMatch(/^[0-9a-f]{64}$/)
    expect(c.port).toBe(8765)
    expect(statSync(p).mode & 0o777).toBe(0o600)
    expect(loadConfig(p).token).toBe(c.token)
    expect(JSON.parse(readFileSync(p, 'utf8')).token).toBe(c.token)
  })
})
