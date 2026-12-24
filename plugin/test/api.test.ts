import { describe, it, expect, vi, afterEach } from 'vitest'
import { BridgeApi, GET_TIMEOUT_MS, POST_TIMEOUT_MS } from '../src/api'

const fakeFetch = (status: number, body: unknown, seen: any[] = []) =>
  (async (url: string, init: any) => { seen.push({ url, init }); return new Response(JSON.stringify(body), { status }) }) as any

afterEach(() => { vi.useRealTimers() })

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
  it('an answer without the bridge\'s own reply is unknown, not "not sent"', async () => {
    const a = { itemId: 'i', revision: 1, optionId: 'o' }
    const lost = new BridgeApi('https://h.example', 't', (async () => { throw new TypeError('x') }) as any)
    const proxy = new BridgeApi('https://h.example', 't', (async () => new Response('Bad Gateway', { status: 502 })) as any)
    expect(await lost.answer('s', a)).toEqual({ ok: false, error: 'answer_unknown' })
    expect(await proxy.answer('s', a)).toEqual({ ok: false, error: 'answer_unknown' })
    expect(await proxy.status()).toEqual({ ok: false, error: 'http_502' })
  })
  it('refuses a 200 reply that is not the bridge\'s', async () => {
    const api = new BridgeApi('https://h.example', 't', fakeFetch(200, { status: 'ok' }))
    expect(await api.status()).toEqual({ ok: false, error: 'bad_reply' })
    expect(await api.item('s')).toEqual({ ok: false, error: 'bad_reply' })
    expect(await api.answer('s', { itemId: 'i', revision: 1, optionId: 'o' })).toEqual({ ok: false, error: 'answer_unknown' })
  })
  it('cuts off a request that never settles', async () => {
    vi.useFakeTimers()
    const api = new BridgeApi('https://h.example', 't', (_u, init) =>
      new Promise((_, reject) => init.signal.addEventListener('abort', () => reject(new Error('aborted')))))
    const get = api.status()
    await vi.advanceTimersByTimeAsync(GET_TIMEOUT_MS)
    expect(await get).toEqual({ ok: false, error: 'network' })
    const post = api.answer('s', { itemId: 'i', revision: 1, optionId: 'o' })
    await vi.advanceTimersByTimeAsync(POST_TIMEOUT_MS)
    expect(await post).toEqual({ ok: false, error: 'answer_unknown' })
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
