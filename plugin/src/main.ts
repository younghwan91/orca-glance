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

let shown = ''
function draw() {
  const content = fitBytes(text())
  if (content === shown) return
  shown = content
  bridge.textContainerUpgrade(new TextContainerUpgrade({ containerID: TEXT_ID, containerName: TEXT_NAME, content })).catch(() => {})
}

// One status request at a time: a slow bridge must not pile up polls or let an older reply land last.
let refreshing: Promise<void> | null = null
function refresh(): Promise<void> {
  refreshing ??= loadStatus().finally(() => { refreshing = null })
  return refreshing
}

async function loadStatus() {
  if (!api) { statusError = 'not_configured'; draw(); return }
  const r = await api.status()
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
  if (sending) return // the result must not land on top of another screen the user moved to
  // Double-tap still exits while the bridge is down.
  const wasStale = screen.kind === 'board' && (!polling() || (statusError != null && ev !== 'double'))
  lastInput = Date.now()
  if (wasStale) { await refresh(); return } // first gesture on a frozen board just wakes it
  const r = reduce(screen, ev, { status, detail, now: Date.now() })
  screen = r.screen
  draw()
  const e = r.effect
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

const page = new TextContainerProperty({
  xPosition: 0, yPosition: 0, width: SCREEN_W, height: SCREEN_H,
  borderWidth: 0, paddingLength: 4,
  containerID: TEXT_ID, containerName: TEXT_NAME,
  content: 'Orca Glance', isEventCapture: 1,
})
await bridge.createStartUpPageContainer(new CreateStartUpPageContainer({ containerTotalNum: 1, textObject: [page] }))

bridge.onEvenHubEvent((ev: any) => {
  const e = eventOf(ev)
  if (e === 'foreground') { lastInput = Date.now(); refresh(); return }
  if (e) void handle(e)
})

// Poll while the board is showing and someone used the glasses recently.
setInterval(() => {
  if (screen.kind !== 'board') return
  if (polling()) refresh()
  else draw() // keeps the "멈춤 · N분 전 화면" banner current
}, POLL_MS)
refresh()

// ---- phone page -----------------------------------------------------------
const root = document.getElementById('app')!
const showPhone = () =>
  renderPhone(root, {
    settings,
    built: Boolean(built.origin && built.token),
    onSave: async next => {
      settings = next
      await bridge.setLocalStorage(SETTINGS_KEY, JSON.stringify(next)).catch(() => {})
      api = next.origin && next.token ? new BridgeApi(next.origin, next.token) : null
      refresh()
    },
    onTest: async next => {
      const r = await new BridgeApi(next.origin, next.token).status()
      if (!r.ok) return errorText(r.error)
      const c = r.data.counts
      return `연결됨 · 응답 필요 ${c.blocked + c.waiting} · 작업 ${c.working} · 완료 ${c.done}`
    },
  })
showPhone()
