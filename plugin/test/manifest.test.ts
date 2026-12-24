import { describe, it, expect } from 'vitest'
import { readFileSync } from 'node:fs'
import { manifestFor, buildEnv } from '../scripts/manifest.mjs'

const app = JSON.parse(readFileSync(new URL('../app.json', import.meta.url), 'utf8'))
const pkg = JSON.parse(readFileSync(new URL('../package.json', import.meta.url), 'utf8'))

describe('manifest', () => {
  it('app.json and package.json versions match', () => expect(app.version).toBe(pkg.version))
  it('ships the placeholder origin', () => expect(app.permissions[0].whitelist).toEqual(['https://YOUR-HOST.YOUR-TAILNET.ts.net']))
  it('manifestFor swaps in the given origin without touching the original', () => {
    const before = JSON.stringify(app)
    const m = manifestFor(app, 'https://box.' + 'example.ts.net/')
    expect(m.permissions[0].whitelist).toEqual(['https://box.' + 'example.ts.net'])
    expect(JSON.stringify(app)).toBe(before)
  })
  it('manifestFor rejects non-https origins', () => {
    expect(() => manifestFor(app, 'http://box.example')).toThrow(/https/)
    expect(() => manifestFor(app, 'box.example')).toThrow(/https/)
    expect(() => manifestFor(app, app.permissions[0].whitelist[0])).toThrow(/replace YOUR-HOST/)
  })
})

describe('buildEnv', () => {
  it('passes the origin and the bridge token to the build', () => {
    const env = buildEnv('https://box.' + 'example.ts.net/', JSON.stringify({ token: 'x'.repeat(40), port: 8765 }))
    expect(env).toEqual({ VITE_BRIDGE_ORIGIN: 'https://box.' + 'example.ts.net', VITE_BRIDGE_TOKEN: 'x'.repeat(40) })
  })
  it('fails clearly without a usable token', () => {
    expect(() => buildEnv('https://box.' + 'example.ts.net', '{}')).toThrow(/token/)
  })
})
