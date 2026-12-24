import http from 'node:http'
import { describe, it, expect, vi, beforeEach, afterEach } from 'vitest'
import { readFileSync } from 'node:fs'
import { join } from 'node:path'
import { tempDir } from './tmp.js'

const tty = process.stdout.isTTY
let path: string
const listen = vi.fn()
const log = vi.fn()

beforeEach(() => {
  vi.resetModules()
  const dir = tempDir()
  path = join(dir, 'config.json')
  vi.stubEnv('ORCA_GLANCE_CONFIG', path)
  vi.stubEnv('ORCA_USER_DATA_PATH', dir)
  vi.spyOn(console, 'warn').mockImplementation(() => {})
  // Never opens the real port: a live bridge may be using it.
  listen.mockReset()
  log.mockReset()
  vi.spyOn(http.Server.prototype, 'listen').mockImplementation(function (this: http.Server, ...args: unknown[]) { listen(...args); return this })
  vi.spyOn(console, 'log').mockImplementation(log)
})
afterEach(() => { process.stdout.isTTY = tty; vi.restoreAllMocks(); vi.unstubAllEnvs() })

async function firstRun(isTTY: boolean) {
  process.stdout.isTTY = isTTY
  await import('../src/main.js')
  return { token: JSON.parse(readFileSync(path, 'utf8')).token as string, logged: JSON.stringify(log.mock.calls) }
}

describe('main', () => {
  it('listens on loopback only', async () => {
    await firstRun(false)
    expect(listen).toHaveBeenCalledTimes(1)
    expect(listen.mock.calls[0].slice(0, 2)).toEqual([8765, '127.0.0.1'])
  })
  it('keeps a new token out of a service log', async () => {
    const { token, logged } = await firstRun(false)
    expect(logged).toContain('Created')
    expect(logged).not.toContain(token)
  })
  it('shows a new token in an interactive terminal', async () => {
    const { token, logged } = await firstRun(true)
    expect(logged).toContain(token)
  })
})
