// Drives the real main.ts with a fake Even bridge and a scripted fetch.
import { describe, it, expect, vi, beforeEach, afterEach } from 'vitest'
import { OsEventTypeList as T } from '@evenrealities/even_hub_sdk'
import { GET_TIMEOUT_MS } from '../src/api'
import type { Status } from '../src/api'
import type { PhoneProps } from '../src/phone'

const phone = vi.hoisted(() => ({ props: null as PhoneProps | null }))
const even = vi.hoisted(() => ({
  shown: '', frames: [] as string[], exits: 0, accept: true, ackMs: 0, emit: (_: unknown) => {},
  getLocalStorage: async () => JSON.stringify({ origin: 'https://h.example', token: 't' }),
  setLocalStorage: async () => true,
  textContainerUpgrade: async (u: { content?: string }) => { if (even.accept) { even.shown = u.content ?? ''; even.frames.push(even.shown) } if (even.ackMs) await new Promise(r => setTimeout(r, even.ackMs)); return even.accept },
  createStartUpPageContainer: async () => 0,
  shutDownPageContainer: async () => { even.exits++; return true },
  onEvenHubEvent: (f: (e: unknown) => void) => { even.emit = f },
}))
vi.mock('@evenrealities/even_hub_sdk', async orig => ({ ...(await orig<object>()), waitForEvenAppBridge: async () => even }))
vi.mock('../src/phone', async orig => ({ ...(await orig<object>()), renderPhone: (_: unknown, p: PhoneProps) => { phone.props = p } }))

const row = (id: string) => ({ id, state: 'blocked' as const, title: `T-${id}`, workspace: 'w', summary: 's', unread: false, updatedAt: 1, since: 1 })
const status: Status = { counts: { blocked: 2, waiting: 0, working: 0, done: 0 }, items: [row('a'), row('b')] }
const detail = (id: string) => ({ message: '', prompt: { kind: 'approval', itemId: `p-${id}`, revision: 1, text: 'go?', readOnly: false,
  options: [{ id: 'allow', label: 'Allow', phoneOnly: false }, { id: 'deny', label: 'Deny', phoneOnly: false }] } })

type Req = { method: string; path: string; body: any; reply: (body: unknown, code?: number) => Promise<void> }
let reqs: Req[]
let auto: (r: Req) => void

const settle = () => vi.advanceTimersByTimeAsync(0)
const gesture = async (eventType: T) => { even.emit({ sysEvent: { eventType } }); await settle() }
const tap = () => gesture(T.CLICK_EVENT)
const swipeDown = () => gesture(T.SCROLL_BOTTOM_EVENT)
const doubleTap = () => gesture(T.DOUBLE_CLICK_EVENT)
const longPress = () => gesture(T.LONG_PRESS_EVENT)
const wait = (ms: number) => vi.advanceTimersByTimeAsync(ms)
const posts = () => reqs.filter(r => r.method === 'POST')

/** Answers GETs at once; leaves POSTs to the test. */
const answerGets = (r: Req) => {
  if (r.method === 'GET') void r.reply(r.path === '/status' ? status : detail(r.path.split('/')[2]))
}

beforeEach(async () => {
  vi.useFakeTimers()
  vi.resetModules()
  reqs = []
  auto = answerGets
  even.exits = 0
  even.accept = true
  even.ackMs = 0
  vi.stubGlobal('document', { getElementById: () => ({}) })
  vi.stubGlobal('fetch', (url: string, init: any) => new Promise((resolve, reject) => {
    init.signal.addEventListener('abort', () => reject(new Error('aborted')))
    const r: Req = { method: init.method, path: new URL(url).pathname, body: init.body && JSON.parse(init.body),
      reply: async (body, code = 200) => { resolve(new Response(JSON.stringify(body), { status: code })); await settle() } }
    reqs.push(r)
    auto(r)
  }))
  await import('../src/main')
  await settle()
})
afterEach(() => { vi.clearAllTimers(); vi.useRealTimers(); vi.unstubAllGlobals() })

const openConfirm = async () => { await tap(); await tap(); await wait(500); expect(even.shown).toContain('이렇게 보낼까요?') }

describe('main', () => {
  it('shows the board', () => expect(even.shown).toContain('응답 필요 2'))

  it('ignores gestures while an answer is in flight, then shows its result', async () => {
    await openConfirm()
    await tap()
    expect(even.shown).toBe('보내는 중…')
    await tap(); await tap(); await doubleTap()
    expect(even.shown).toBe('보내는 중…')
    expect(posts()).toHaveLength(1)
    await posts()[0].reply({ ok: true })
    expect(even.shown).toContain('보냄 · Allow')
  })

  it('never sends from a confirm page the glasses refused to draw', async () => {
    await tap()
    even.accept = false
    await tap()
    await wait(500)
    await tap()
    expect(posts()).toHaveLength(0)
    even.accept = true
    await wait(2500) // the 3 s tick redraws it just now
    expect(even.shown).toContain('이렇게 보낼까요?')
    await tap()
    expect(posts()).toHaveLength(0) // the tap guard counts from when the page appeared
    await wait(500)
    await tap()
    expect(posts()).toHaveLength(1)
  })

  it('sends the option the confirm page names', async () => {
    await tap()
    await swipeDown()
    await tap()
    await wait(500)
    expect(even.shown).toContain('② Deny')
    expect(even.shown).not.toContain('Allow')
    await tap()
    expect(posts()[0]).toMatchObject({ path: '/items/a/answer', body: { itemId: 'p-a', revision: 1, optionId: 'deny' } })
  })

  it('the first tap on a paused board only wakes it', async () => {
    await wait(6 * 60_000)
    expect(even.shown).toContain('멈춤')
    await tap()
    expect(even.shown).toContain('응답 필요 2')
    await tap()
    expect(even.shown).toContain('승인 요청 · T-a')
  })

  it('the cursor stays on its agent when a poll re-sorts the board', async () => {
    auto = r => (r.path === '/status' ? void r.reply({ ...status, items: [row('b'), row('a')] }) : answerGets(r))
    await wait(3000)
    await tap()
    expect(even.shown).toContain('승인 요청 · T-a')
  })

  it('the phone page saves settings, says when it could not, and names a bad address', async () => {
    const next = { origin: 'https://new.example', token: 'n' }
    expect(await phone.props!.onSave(next)).toBe(true)
    even.setLocalStorage = async () => false
    expect(await phone.props!.onSave(next)).toBe(false)
    even.setLocalStorage = async () => true
    expect(await phone.props!.onTest(next)).toBe('연결됨 · 응답 필요 2 · 작업 0 · 완료 0')
    auto = r => void r.reply({ hello: 1 })
    expect(await phone.props!.onTest(next)).toContain('주소 확인')
  })

  it('draws the board as soon as the notice ends, without waiting for /status', async () => {
    await openConfirm()
    await tap()
    auto = () => {}
    await posts()[0].reply({ ok: true })
    await wait(2500)
    expect(even.shown).toContain('응답 필요 2')
  })

  it('recovers from a status request that never settles', async () => {
    auto = () => {}
    await wait(3000 + GET_TIMEOUT_MS)
    expect(even.shown).toContain('연결 끊김')
    auto = answerGets
    await longPress()
    await wait(3000)
    expect(even.shown).toContain('응답 필요 2')
  })

  it('never shows one agent\'s prompt under another agent\'s title', async () => {
    await tap()
    await doubleTap()
    await swipeDown()
    even.frames = []
    await tap()
    expect(even.frames[0]).toContain('T-b')
    expect(even.frames[0]).toContain('불러오는 중')
  })

  it('after a cancel, sends only once the confirm page has been drawn again', async () => {
    await openConfirm()
    even.ackMs = 1500
    even.frames = []
    await doubleTap() // the item page shows at once, its acknowledgement is late
    await tap()
    await wait(500)
    await tap()
    expect(even.frames).toHaveLength(1)
    expect(posts()).toHaveLength(0)
    await wait(3000)
    expect(even.shown).toContain('이렇게 보낼까요?')
  })

  it('goes back to the right page after a draw whose acknowledgement came too late', async () => {
    even.ackMs = 3500
    await tap()
    await wait(3100)
    even.ackMs = 0
    expect(even.shown).toContain('승인 요청')
    await doubleTap()
    expect(even.shown).toContain('응답 필요 2')
  })

  it('stops polling and says so while the plugin is not in front', async () => {
    await gesture(T.FOREGROUND_EXIT_EVENT)
    reqs = []
    even.frames = []
    await wait(10 * 60_000)
    expect(reqs).toHaveLength(0)
    expect(even.shown).toContain('멈춤')
    expect(even.frames.length).toBeLessThanOrEqual(11) // the minute counter only
    await gesture(T.FOREGROUND_ENTER_EVENT)
    expect(reqs).toHaveLength(1)
    await wait(3000)
    expect(reqs).toHaveLength(2)
  })

  it('a gesture after leaving only refreshes the old board, then polling goes on', async () => {
    await gesture(T.FOREGROUND_EXIT_EVENT)
    expect(even.shown).toContain('멈춤')
    reqs = []
    await tap()
    expect(even.shown).toContain('응답 필요 2')
    expect(reqs.map(r => r.path)).toEqual(['/status'])
    await wait(3000)
    expect(reqs).toHaveLength(2)
  })

  it('new settings take effect at once, whatever the old bridge does', async () => {
    await wait(6 * 60_000) // typing a token takes no glasses gesture
    const old: Req[] = []
    auto = r => { old.push(r) }
    await gesture(T.FOREGROUND_ENTER_EVENT)
    expect(old).toHaveLength(1)
    auto = answerGets
    reqs = []
    await phone.props!.onSave({ origin: 'https://new.example', token: 'n' })
    await settle()
    expect(reqs).toHaveLength(1)
    await old[0].reply({ error: 'unauthorized' }, 401)
    expect(even.shown).toContain('응답 필요 2')
    await wait(3000)
    expect(reqs).toHaveLength(2)
  })

  it('double-tap exits while the bridge is failing', async () => {
    auto = r => void r.reply({ error: 'orca_unavailable' }, 503)
    await wait(3000)
    expect(even.shown).toContain('연결 끊김')
    await doubleTap()
    expect(even.exits).toBe(1)
  })

  it('a replaced item load does not move the option cursor', async () => {
    auto = () => {}
    await tap()
    await longPress()
    const [first, second] = reqs.filter(r => r.path === '/items/a')
    await second.reply(detail('a'))
    await swipeDown()
    expect(even.shown).toContain('> ② Deny')
    await first.reply(detail('a'))
    expect(even.shown).toContain('> ② Deny')
  })
})
