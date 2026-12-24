import { describe, it, expect, afterEach, vi } from 'vitest'
import { createServer, type Server } from 'node:net'
import { writeFileSync } from 'node:fs'
import { join } from 'node:path'
import { tempDir as tmp } from './tmp.js'
import { createHash } from 'node:crypto'
import { OrcaRpc, OrcaError, readRuntime, runtimeDirs, payloadFingerprint, makeEnvelope } from '../src/orca-rpc.js'

type Handler = (req: any, write: (o: unknown) => void) => void
const servers: Server[] = []
afterEach(() => { servers.splice(0).forEach(s => s.close()) })

function fakeOrca(dir: string, token: string, handler: Handler, name = 'o.sock') {
  const socketPath = join(dir, name)
  const seen: any[] = []
  const srv = createServer(sock => {
    let buf = ''
    sock.on('data', d => {
      buf += d
      let i
      while ((i = buf.indexOf('\n')) >= 0) {
        const req = JSON.parse(buf.slice(0, i)); buf = buf.slice(i + 1)
        seen.push(req)
        const w: any = (o: unknown) => sock.write(JSON.stringify(o) + '\n')
        w.raw = (b: Buffer) => sock.write(b)
        w.end = () => sock.end()
        handler(req, w)
      }
    })
  })
  srv.listen(socketPath)
  servers.push(srv)
  writeFileSync(join(dir, 'orca-runtime.json'), JSON.stringify({
    runtimeId: 'r', transports: [{ kind: 'websocket', endpoint: 'ws://127.0.0.1:1' }, { kind: 'unix', endpoint: socketPath }], authToken: token,
  }))
  return { seen, ready: new Promise(r => srv.on('listening', r)) }
}

describe('readRuntime', () => {
  it('picks the unix transport and token', () => {
    const d = tmp()
    writeFileSync(join(d, 'orca-runtime.json'), JSON.stringify({ transports: [{ kind: 'unix', endpoint: '/x.sock' }], authToken: 't' }))
    expect(readRuntime(d)).toEqual({ socketPath: '/x.sock', authToken: 't' })
  })
})

describe('runtimeDirs', () => {
  afterEach(() => { vi.unstubAllEnvs() })
  it('looks in the daemon folder, then in the desktop app profile', () => {
    vi.stubEnv('ORCA_USER_DATA_PATH', '')
    vi.stubEnv('XDG_CONFIG_HOME', '')
    expect(runtimeDirs('linux', '/h')).toEqual(['/h/.orca', '/h/.config/orca'])
    expect(runtimeDirs('darwin', '/h')).toEqual(['/h/.orca', '/h/Library/Application Support/orca'])
    vi.stubEnv('ORCA_USER_DATA_PATH', '/x')
    expect(runtimeDirs('linux', '/h')).toEqual(['/x'])
  })
  it('reads the first folder that has a runtime file', () => {
    const d = tmp()
    writeFileSync(join(d, 'orca-runtime.json'), JSON.stringify({ transports: [{ kind: 'unix', endpoint: '/y.sock' }], authToken: 't' }))
    expect(readRuntime([join(d, 'missing'), d]).socketPath).toBe('/y.sock')
  })
})

describe('OrcaRpc.call', () => {
  it('sends id, authToken, method, params and resolves the matching reply', async () => {
    const d = tmp()
    const f = fakeOrca(d, 'tok', (req, w) => { w({ _keepalive: true }); w({ id: 'other', ok: true, result: 0 }); w({ id: req.id, ok: true, result: { n: 1 } }) })
    await f.ready
    const r = await new OrcaRpc({ dir: d }).call('worktree.ps', { a: 1 })
    expect(r).toEqual({ n: 1 })
    expect(f.seen[0]).toMatchObject({ authToken: 'tok', method: 'worktree.ps', params: { a: 1 } })
    expect(typeof f.seen[0].id).toBe('string')
  })

  it('keeps multi-byte text intact when a reply is split mid-character', async () => {
    const d = tmp()
    const f = fakeOrca(d, 't', (req, w) => {
      const line = Buffer.from(JSON.stringify({ id: req.id, ok: true, result: '한글😀' }) + '\n')
      const cut = line.indexOf(Buffer.from('한')) + 1
      ;(w as any).raw(line.subarray(0, cut)); setTimeout(() => (w as any).raw(line.subarray(cut)), 20)
    })
    await f.ready
    expect(await new OrcaRpc({ dir: d }).call('x')).toBe('한글😀')
  })

  it('maps ok:false to OrcaError rpc', async () => {
    const d = tmp()
    const f = fakeOrca(d, 't', (req, w) => w({ id: req.id, ok: false, error: { code: 'nope', message: 'bad' } }))
    await f.ready
    await expect(new OrcaRpc({ dir: d }).call('x')).rejects.toMatchObject({ code: 'rpc', orcaCode: 'nope' })
  })

  it('maps a missing socket to unavailable', async () => {
    const d = tmp()
    writeFileSync(join(d, 'orca-runtime.json'), JSON.stringify({ transports: [{ kind: 'unix', endpoint: join(d, 'gone.sock') }], authToken: 't' }))
    await expect(new OrcaRpc({ dir: d }).call('x')).rejects.toBeInstanceOf(OrcaError)
    await expect(new OrcaRpc({ dir: d }).call('x')).rejects.toMatchObject({ code: 'unavailable' })
  })

  it('a connection dropped after the request was sent is no_reply, not unavailable', async () => {
    const d = tmp()
    const f = fakeOrca(d, 'tok', (_req, w) => (w as any).end())
    await f.ready
    await expect(new OrcaRpc({ dir: d }).call('x')).rejects.toMatchObject({ code: 'no_reply' })
    expect(f.seen).toHaveLength(1)
  })

  it('maps a missing runtime file to unavailable', async () => {
    await expect(new OrcaRpc({ dir: tmp() }).call('x')).rejects.toMatchObject({ code: 'unavailable' })
  })

  it('times out when no reply comes', async () => {
    const d = tmp()
    const f = fakeOrca(d, 't', () => {})
    await f.ready
    await expect(new OrcaRpc({ dir: d, timeoutMs: 50 }).call('x')).rejects.toMatchObject({ code: 'timeout' })
  })

  it('reconnects after runtime file changes', async () => {
    const d = tmp()
    const a = fakeOrca(d, 'old', (req, w) => w({ id: req.id, ok: true, result: 'a' }), 'a.sock')
    await a.ready
    const rpc = new OrcaRpc({ dir: d })
    expect(await rpc.call('x')).toBe('a')
    const b = fakeOrca(d, 'new', (req, w) => w({ id: req.id, ok: true, result: 'b' }), 'b.sock')
    await b.ready
    expect(await rpc.call('x')).toBe('b')
    expect(b.seen[0].authToken).toBe('new')
  })
})

describe('payloadFingerprint', () => {
  it('matches Orca canonical form: sorted keys, undefined dropped', () => {
    const expected = createHash('sha256').update(
      '{"fields":{"expectedRevision":3,"itemId":"i1","optionId":"allow_once"},"method":"agentSession.respondTo:approval","sessionId":"s1"}',
    ).digest('hex')
    expect(payloadFingerprint('agentSession.respondTo:approval', 's1', { itemId: 'i1', expectedRevision: 3, optionId: 'allow_once', feedback: undefined })).toBe(expected)
  })
})

describe('makeEnvelope', () => {
  it('builds sessionId, operation id, fence and fingerprint', () => {
    const env = makeEnvelope('agentSession.respondTo:question', 's1', { epoch: 2 }, { itemId: 'i', expectedRevision: 1, optionId: 'o' })
    expect(env.sessionId).toBe('s1')
    expect(env.clientOperationId).toMatch(/^\d{13}-[0-9a-f]{32}$/)
    expect(env.expectedRuntimeFence).toEqual({ epoch: 2 })
    expect(env.payloadFingerprint).toBe(payloadFingerprint('agentSession.respondTo:question', 's1', { itemId: 'i', expectedRevision: 1, optionId: 'o' }))
  })
})
