import {
  waitForEvenAppBridge,
  TextContainerProperty,
  CreateStartUpPageContainer,
  TextContainerUpgrade,
} from '@evenrealities/even_hub_sdk'
import { eventOf } from './events'
import { BridgeApi, type ItemDetail, type Status } from './api'
import { boardText, itemText, confirmText, errorText } from './board'
import { reduce, afterAnswer, firstSelectable, type Screen, type Event } from './nav'
import { renderPhone, parseSettings, SETTINGS_KEY, type Settings } from './phone'

const SCREEN_W = 576
const SCREEN_H = 288
const TEXT_ID = 1
const TEXT_NAME = 'main'
const POLL_MS = 3000
const IDLE_MS = 5 * 60_000
const NOTICE_MS = 2500

const bridge = await waitForEvenAppBridge()

let settings: Settings = parseSettings(await bridge.getLocalStorage(SETTINGS_KEY).catch(() => null))

let api: BridgeApi | null = settings.origin && settings.token ? new BridgeApi(settings.origin, settings.token) : null
let screen: Screen = { kind: 'board', cursor: 0 }
let status: Status | null = null
let statusError: string | null = api ? null : 'not_configured'
let detail: ItemDetail | null = null
let lastInput = Date.now()
let noticeTimer: ReturnType<typeof setTimeout> | undefined

function text(): string {
  switch (screen.kind) {
    case 'board':
      if (statusError) return errorText(statusError)
      return status ? boardText(status, screen.cursor) : 'Loading…'
    case 'item':
      return itemText(status?.items.find(i => i.id === (screen as any).id), detail, screen.cursor)
    case 'confirm': {
      const opt = detail?.prompt?.options[screen.optionIndex]
      return confirmText(status?.items.find(i => i.id === (screen as any).id), opt?.label ?? '')
    }
    case 'notice':
      return screen.text
  }
}

let shown = ''
function draw() {
  const content = text()
  if (content === shown) return
  shown = content
  bridge.textContainerUpgrade(new TextContainerUpgrade({ containerID: TEXT_ID, containerName: TEXT_NAME, content })).catch(() => {})
}

async function refresh() {
  if (!api) { statusError = 'not_configured'; draw(); return }
  const r = await api.status()
  if (r.ok) {
    status = r.data
    statusError = null
    if (screen.kind === 'board') screen = { kind: 'board', cursor: Math.min(screen.cursor, Math.max(0, status.items.length - 1)) }
  } else {
    statusError = r.error
  }
  draw()
}

async function openItem(id: string) {
  if (!api) return
  detail = null
  draw()
  const r = await api.item(id)
  if (screen.kind !== 'item' || screen.id !== id) return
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
    if (screen.kind === 'notice') { screen = { kind: 'board', cursor: 0 }; refresh() }
  }, NOTICE_MS)
}

async function handle(ev: Event) {
  lastInput = Date.now()
  const r = reduce(screen, ev, { status, detail })
  screen = r.screen
  draw()
  const e = r.effect
  if (!e) return
  if (e === 'exit') { bridge.shutDownPageContainer(1); return }
  if (e === 'refresh') { refresh(); return }
  if ('open' in e) { openItem(e.open); return }
  if ('answer' in e && api) {
    const { id, ...answer } = e.answer
    screen = afterAnswer(await api.answer(id, answer))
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
  if (screen.kind === 'board' && Date.now() - lastInput < IDLE_MS) refresh()
}, POLL_MS)
refresh()

// ---- phone page -----------------------------------------------------------
const root = document.getElementById('app')!
const showPhone = () =>
  renderPhone(root, {
    settings,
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
      return `Connected: ${c.blocked} need approval, ${c.waiting} questions, ${c.working} working, ${c.done} done`
    },
  })
showPhone()
