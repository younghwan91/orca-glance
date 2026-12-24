// Client for orcad's local unix socket: one JSON line per request, NDJSON replies.
// The socket path and owner token live in orca-runtime.json in Orca's data folder
// and change when orcad restarts, so the file is re-read on every call.
import { connect } from 'node:net'
import { readFileSync } from 'node:fs'
import { createHash, randomBytes } from 'node:crypto'
import { homedir } from 'node:os'
import { join } from 'node:path'

/** `no_reply`: the connection dropped after the request was written, so Orca may have acted on it. */
export type OrcaErrorCode = 'unavailable' | 'no_reply' | 'timeout' | 'rpc'

export class OrcaError extends Error {
  constructor(public code: OrcaErrorCode, message: string, public orcaCode?: string) {
    super(message)
  }
}

/** Where Orca keeps its runtime file: the host daemon in ~/.orca, the desktop app in its own profile. */
export function runtimeDirs(platform: NodeJS.Platform = process.platform, home = homedir()): string[] {
  if (process.env.ORCA_USER_DATA_PATH) return [process.env.ORCA_USER_DATA_PATH]
  const app = platform === 'darwin' ? join(home, 'Library', 'Application Support', 'orca')
    : join(process.env.XDG_CONFIG_HOME || join(home, '.config'), 'orca')
  return [join(home, '.orca'), app]
}

export function readRuntime(dirs: string | string[] = runtimeDirs()): { socketPath: string; authToken: string } {
  let meta: any
  for (const dir of [dirs].flat()) {
    try { meta = JSON.parse(readFileSync(join(dir, 'orca-runtime.json'), 'utf8')); break } catch { /* try the next one */ }
  }
  if (!meta) throw new OrcaError('unavailable', `no readable orca-runtime.json in ${[dirs].flat().join(' or ')} (is Orca running? set ORCA_USER_DATA_PATH if it is elsewhere)`)
  const unix = (meta?.transports ?? []).find((t: any) => t?.kind === 'unix')
  if (!unix?.endpoint || typeof meta.authToken !== 'string') {
    throw new OrcaError('unavailable', 'Orca runtime has no unix transport')
  }
  return { socketPath: unix.endpoint, authToken: meta.authToken }
}

export class OrcaRpc {
  private dir?: string
  private timeoutMs: number

  constructor(opts: { dir?: string; timeoutMs?: number } = {}) {
    this.dir = opts.dir
    this.timeoutMs = opts.timeoutMs ?? 10_000
  }

  call<T = unknown>(method: string, params?: unknown): Promise<T> {
    let rt: { socketPath: string; authToken: string }
    try {
      rt = readRuntime(this.dir)
    } catch (e) {
      return Promise.reject(e)
    }
    const id = randomBytes(8).toString('hex')
    return new Promise<T>((resolve, reject) => {
      const sock = connect(rt.socketPath)
      sock.setEncoding('utf8') // decode across chunk boundaries, not per chunk
      let tail: string[] = [] // pieces of the unfinished line, joined once so a large reply stays linear
      let settled = false
      let written = false
      const finish = (fn: () => void) => {
        if (settled) return
        settled = true
        clearTimeout(timer)
        sock.destroy()
        fn()
      }
      const timer = setTimeout(() => finish(() => reject(new OrcaError('timeout', `${method} timed out`))), this.timeoutMs)
      const dropped = (message: string) => finish(() => reject(new OrcaError(written ? 'no_reply' : 'unavailable', message)))
      sock.on('error', () => dropped('Orca socket unreachable'))
      sock.on('connect', () => { written = true; sock.write(JSON.stringify({ id, authToken: rt.authToken, method, params }) + '\n') })
      sock.on('data', chunk => {
        tail.push(String(chunk))
        if (!chunk.includes('\n')) return
        const lines = tail.join('').split('\n')
        tail = [lines.pop() ?? '']
        for (const line of lines) {
          let msg: any
          try { msg = JSON.parse(line) } catch { continue }
          if (msg?.id !== id) continue
          if (msg.ok) finish(() => resolve(msg.result as T))
          else finish(() => reject(new OrcaError('rpc', msg.error?.message ?? 'Orca error', msg.error?.code)))
        }
      })
      sock.on('close', () => dropped('Orca closed the connection'))
    })
  }
}

// Same canonical form as Orca's structuredAgentSessionPayloadFingerprint.
function canonicalize(value: unknown): string {
  if (value === null || typeof value !== 'object') return JSON.stringify(value ?? null)
  if (Array.isArray(value)) return `[${value.map(canonicalize).join(',')}]`
  const entries = Object.entries(value as Record<string, unknown>)
    .filter(([, v]) => v !== undefined)
    .sort(([a], [b]) => (a < b ? -1 : a > b ? 1 : 0))
  return `{${entries.map(([k, v]) => `${JSON.stringify(k)}:${canonicalize(v)}`).join(',')}}`
}

export function payloadFingerprint(method: string, sessionId: string, fields: Record<string, unknown>): string {
  return createHash('sha256').update(canonicalize({ method, sessionId, fields })).digest('hex')
}

export type Envelope = {
  sessionId: string
  clientOperationId: string
  expectedRuntimeFence: unknown
  payloadFingerprint: string
}

export function makeEnvelope(method: string, sessionId: string, fence: unknown, fields: Record<string, unknown>): Envelope {
  return {
    sessionId,
    clientOperationId: `${String(Date.now()).padStart(13, '0')}-${randomBytes(16).toString('hex')}`,
    expectedRuntimeFence: fence,
    payloadFingerprint: payloadFingerprint(method, sessionId, fields),
  }
}
