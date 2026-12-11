import { describe, it, expect } from 'vitest'
import { BridgeApi } from '../src/api'

const fakeFetch = (status: number, body: unknown, seen: any[] = []) =>
  (async (url: string, init: any) => { seen.push({ url, init }); return new Response(JSON.stringify(body), { status }) }) as any

describe('BridgeApi', () => {
  it('sends the bearer token and returns data', async () => {
    const seen: any[] = []
    const api = new BridgeApi('https://h.example/', 'tok', fakeFetch(200, { counts: {}, items: [] }, seen))
    const r = await api.status()
    expect(r).toEqual({ ok: true, data: { counts: {}, items: [] } })
    expect(seen[0].url).toBe('https://h.example/status')
    expect(seen[0].init.headers.authorization).toBe('Bearer tok')
  })
  it('maps error bodies', async () => {
    const api = new BridgeApi('https://h.example', 't', fakeFetch(409, { error: 'stale' }))
    expect(await api.answer('s', { itemId: 'i', revision: 1, optionId: 'o' })).toEqual({ ok: false, error: 'stale' })
  })
  it('maps fetch failures to network', async () => {
    const api = new BridgeApi('https://h.example', 't', (async () => { throw new TypeError('x') }) as any)
    expect(await api.item('s')).toEqual({ ok: false, error: 'network' })
  })
  it('posts answers as JSON to the item route', async () => {
    const seen: any[] = []
    const api = new BridgeApi('https://h.example', 't', fakeFetch(200, { ok: true }, seen))
    await api.answer('a b', { itemId: 'i', revision: 2, optionId: 'o' })
    expect(seen[0].url).toBe('https://h.example/items/a%20b/answer')
    expect(seen[0].init.method).toBe('POST')
    expect(JSON.parse(seen[0].init.body)).toEqual({ itemId: 'i', revision: 2, optionId: 'o' })
  })
})
