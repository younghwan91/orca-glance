import {
  waitForEvenAppBridge,
  TextContainerProperty,
  CreateStartUpPageContainer,
  TextContainerUpgrade,
} from '@evenrealities/even_hub_sdk'
import { eventOf } from './events'
import { BridgeApi, type ItemDetail, type Status } from './api'
import { boardText, boardBanner, itemText, fullText, confirmText, errorText } from './board'
import { fitBytes } from './text'
import { reduce, afterAnswer, firstSelectable, reselect, type Screen, type Event } from './nav'
import { renderPhone, parseSettings, SETTINGS_KEY, type Settings } from './phone'

const SCREEN_W = 576
const SCREEN_H = 288
const TEXT_ID = 1
const TEXT_NAME = 'main'
const POLL_MS = 3000
const IDLE_MS = 5 * 60_000
const NOTICE_MS = 2500
const DRAW_TIMEOUT_MS = 3000

const bridge = await waitForEvenAppBridge()

// Set by `npm run pack` so the plugin starts connected; a value saved on the phone wins.
const built: Settings = { origin: import.meta.env.VITE_BRIDGE_ORIGIN ?? '', token: import.meta.env.VITE_BRIDGE_TOKEN ?? '' }
const saved = parseSettings(await bridge.getLocalStorage(SETTINGS_KEY).catch(() => null))
let settings: Settings = saved.origin && saved.token ? saved : built

let api: BridgeApi | null = settings.origin && settings.token ? new BridgeApi(settings.origin, settings.token) : null
let screen: Screen = { kind: 'board', cursor: 0 }
let status: Status | null = null
let statusError: string | null = api ? null : 'not_configured'
let detail: ItemDetail | null = null
let lastInput = Date.now()
let lastOkAt: number | null = null
/** The user left the plugin: nobody sees the glasses page, so neither poll nor draw until they are back. */
let hidden = false
const polling = () => Date.now() - lastInput < IDLE_MS
let noticeTimer: ReturnType<typeof setTimeout> | undefined

const itemOf = (id: string) => status?.items.find(i => i.id === id)

function text(): string {
  const now = Date.now()
  switch (screen.kind) {
    case 'board': {
      if (!status) return statusError ? errorText(statusError) : '불러오는 중…'
      const banner = boardBanner({ now, lastOkAt, error: statusError, polling: polling() })
      return boardText(status, screen.cursor, { now, banner })
    }
    case 'item':
      return itemText(itemOf(screen.id), detail, screen.cursor, now)
    case 'full':
      return fullText(detail, screen.offset)
    case 'confirm':
      return confirmText(itemOf(screen.id), detail, screen.optionIndex)
    case 'notice':
      return screen.text
  }
}

/** What the glasses last accepted. A refused draw leaves it alone, so the next draw tries again. */
let shown = ''
let drawing = false
async function draw() {
  if (drawing) return // the running loop picks up the newest text
  drawing = true
  for (let content = fitBytes(text()); content !== shown; content = fitBytes(text())) {
    if (!(await upgrade(content))) break
    shown = content
    // The tap guard counts from when the user can see the page.
    if (screen.kind === 'confirm' && content === fitBytes(text())) screen = { ...screen, at: Date.now() }
  }
  drawing = false
}

function upgrade(content: string): Promise<boolean> {
  let timer: ReturnType<typeof setTimeout> | undefined
  const late = new Promise<boolean>(resolve => { timer = setTimeout(() => resolve(false), DRAW_TIMEOUT_MS) })
  const sent = bridge.textContainerUpgrade(new TextContainerUpgrade({ containerID: TEXT_ID, containerName: TEXT_NAME, content })).catch(() => false)
  return Promise.race([sent, late]).finally(() => clearTimeout(timer))
}

// One status request at a time: a slow bridge must not pile up polls or let an older reply land last.
let refreshing: Promise<void> | null = null
function refresh(): Promise<void> {
  if (refreshing) return refreshing
  const run = loadStatus().finally(() => { if (refreshing === run) refreshing = null })
  refreshing = run
  return run
}

async function loadStatus() {
  if (!api) { statusError = 'not_configured'; draw(); return }
  const from = api
  const r = await from.status()
  if (from !== api) return // the settings changed meanwhile: this reply is about the old bridge
  if (r.ok) {
    if (screen.kind === 'board') screen = { kind: 'board', cursor: reselect(status, r.data, screen.cursor) }
    status = r.data
    statusError = null
    lastOkAt = Date.now()
  } else {
    statusError = r.error
  }
  draw()
}

let openSeq = 0
async function openItem(id: string) {
  if (!api) return
  const seq = ++openSeq // a reload replaces the load in flight; its late reply must not move the cursor
  detail = null
  draw()
  const r = await api.item(id)
  if (seq !== openSeq || screen.kind !== 'item' || screen.id !== id) return
  if (r.ok) {
    detail = r.data
    screen = { ...screen, cursor: firstSelectable(detail) }
  } else {
    screen = { kind: 'notice', text: errorText(r.error) }
    scheduleNoticeExit()
  }
  draw()
}

function scheduleNoticeExit() {
  clearTimeout(noticeTimer)
  noticeTimer = setTimeout(() => {
    if (screen.kind === 'notice') { screen = { kind: 'board', cursor: 0 }; draw(); refresh() }
  }, NOTICE_MS)
}

let sending = false
async function handle(ev: Event) {
  const wasHidden = hidden
  hidden = false
  if (sending) return // the result must not land on top of another screen the user moved to
  // Double-tap still exits while the bridge is down.
  const wasStale = screen.kind === 'board' && (wasHidden || !polling() || (statusError != null && ev !== 'double'))
  lastInput = Date.now()
  // Never send from a confirm page the glasses did not show.
  if (screen.kind === 'confirm' && ev === 'click' && shown !== fitBytes(text())) { draw(); return }
  if (wasStale) { await refresh(); return } // first gesture on a frozen board just wakes it
  const r = reduce(screen, ev, { status, detail, now: Date.now() })
  screen = r.screen
  const e = r.effect
  // Clear before drawing: the last item's prompt must not show under this item's title.
  if (typeof e === 'object' && 'open' in e) detail = null
  draw()
  if (!e) return
  if (e === 'exit') { bridge.shutDownPageContainer(1); return }
  if (e === 'refresh') { refresh(); return }
  if ('open' in e) { openItem(e.open); return }
  if ('answer' in e && api) {
    const { id, ...answer } = e.answer
    const label = detail?.prompt?.options.find(o => o.id === answer.optionId)?.label ?? ''
    const title = itemOf(id)?.title ?? ''
    clearTimeout(noticeTimer)
    sending = true
    const result = await api.answer(id, answer).finally(() => { sending = false })
    screen = afterAnswer(result, label, title)
    detail = null
    draw()
    scheduleNoticeExit()
  }
}

// ---- phone page -----------------------------------------------------------
const root = document.getElementById('app')!
const showPhone = () =>
  renderPhone(root, {
    settings,
    built: Boolean(built.origin && built.token),
    onSave: async next => {
      settings = next
      const stored = await bridge.setLocalStorage(SETTINGS_KEY, JSON.stringify(next)).catch(() => false)
      api = next.origin && next.token ? new BridgeApi(next.origin, next.token) : null
      lastInput = Date.now()
      refreshing = null // do not wait for the old bridge
      refresh()
      return stored
    },
    onTest: async next => {
      const r = await new BridgeApi(next.origin, next.token).status()
      if (!r.ok) return errorText(r.error)
      const c = r.data.counts
      return `연결됨 · 응답 필요 ${c.blocked + c.waiting} · 작업 ${c.working} · 완료 ${c.done}`
    },
  })
showPhone()

// ---- glasses page ---------------------------------------------------------
const page = new TextContainerProperty({
  xPosition: 0, yPosition: 0, width: SCREEN_W, height: SCREEN_H,
  borderWidth: 0, paddingLength: 4,
  containerID: TEXT_ID, containerName: TEXT_NAME,
  content: 'Orca Glance', isEventCapture: 1,
})
await bridge.createStartUpPageContainer(new CreateStartUpPageContainer({ containerTotalNum: 1, textObject: [page] })).catch(() => {})

bridge.onEvenHubEvent((ev: any) => {
  const e = eventOf(ev)
  if (e === 'hidden') { hidden = true; return }
  if (e === 'foreground') { hidden = false; lastInput = Date.now(); refresh(); return }
  if (e) void handle(e)
})

// Poll while the board is showing and someone used the glasses recently.
setInterval(() => {
  if (hidden) return
  if (screen.kind === 'board' && polling()) refresh()
  else draw() // retries a refused draw and keeps the "멈춤 · N분 전 화면" banner current
}, POLL_MS)
refresh()
