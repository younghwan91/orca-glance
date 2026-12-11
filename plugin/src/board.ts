// Everything the glasses show, as text. Korean copy; tool names, commands and
// agent-written labels stay as they are. Measured in the simulator: a line holds
// 58 cells (29 Hangul) and the screen shows 10 lines.
import type { AgentState, ItemDetail, Status, StatusItem } from './api'
import { truncate, wrap } from './text'

export const TAGS: Record<AgentState, string> = { blocked: '승인', waiting: '질문', working: '작업', done: '완료' }
/** Lines the 288 px screen shows. */
export const SCREEN_LINES = 10
/** Cells a line may use before the font wraps it. */
export const LINE_CELLS = 58
const WRAP_COLS = LINE_CELLS
/** Lines under the header on the board. */
const BOARD_LINES = SCREEN_LINES - 1
/** Prompt text lines shown above the options before "(+N줄)". */
const PROMPT_LINES = 3
/** header + prompt + (+N줄) + blank + options = SCREEN_LINES */
const OPTION_ROWS = SCREEN_LINES - PROMPT_LINES - 3
/** Lines of a scrolling page (message detail) under its header. */
const PAGE = SCREEN_LINES - 1
/** Lines of the full-view page under its header. */
const FULL_PAGE = SCREEN_LINES - 1
const INDENT = ' '.repeat(8)
export const FULL_VIEW = '전체 보기'

const MIN = 60_000
const marker = (on: boolean) => (on ? '> ' : '  ')
const fit = (s: string) => truncate(s, LINE_CELLS)

/** Elapsed time in Korean: 방금, 4분, 1시간, 2일. */
export function ago(ms: number): string {
  if (ms < MIN) return '방금'
  if (ms < 60 * MIN) return `${Math.floor(ms / MIN)}분`
  if (ms < 24 * 60 * MIN) return `${Math.floor(ms / (60 * MIN))}시간`
  return `${Math.floor(ms / (24 * 60 * MIN))}일`
}
/** "4분째" / "12분 전" style, with 방금 left bare. */
const agoWith = (ms: number, suffix: string, fresh = '방금') => (ms < MIN ? fresh : `${ago(ms)}${suffix}`)

const needsYou = (it: StatusItem) => it.state === 'blocked' || it.state === 'waiting'

function rowLines(it: StatusItem, selected: boolean, now: number): string[] {
  const dot = it.state === 'done' && it.unread ? '•' : ' '
  const tag = it.prompt === 'question' ? '질문' : it.prompt === 'approval' ? '승인' : TAGS[it.state]
  const head = `${marker(selected)}${tag}${dot} ${it.title}`
  if (needsYou(it)) return [fit(head), fit(INDENT + it.summary)]
  const when = it.state === 'working' ? agoWith(now - it.since, '째', '방금 시작') : agoWith(now - it.updatedAt, ' 전')
  return [fit(`${head} · ${when}`)]
}

function headerLine(status: Status): string {
  const c = status.counts
  const need = c.blocked + c.waiting
  if (need === 0) return `확인할 것 없음 · 작업 ${c.working} · 완료 ${c.done}`
  const fresh = status.items.filter(i => i.state === 'done' && i.unread).length
  return `• 응답 필요 ${need}   작업 ${c.working}   완료 ${c.done}${fresh ? `(새 ${fresh})` : ''}`
}

export function boardText(status: Status, cursor: number, opts: { now: number; banner?: string | null }): string {
  const head = opts.banner ?? headerLine(status)
  const n = status.items.length
  if (n === 0) return `${head}\n돌고 있는 에이전트가 없어요`
  const heights = status.items.map(it => (needsYou(it) ? 2 : 1))
  // Smallest start that keeps the cursor inside a window of BOARD_LINES (footer included).
  for (let start = 0; start <= cursor; start++) {
    let used = 0
    let end = start
    while (end < n && used + heights[end] <= BOARD_LINES) used += heights[end++]
    while (end < n && used > BOARD_LINES - 1 && end > start) used -= heights[--end] // room for the footer
    if (cursor >= end) continue
    const lines = status.items.slice(start, end).flatMap((it, j) => rowLines(it, start + j === cursor, opts.now))
    if (end < n) lines.push(`${' '.repeat(24)}▼ ${n - end}개 더`)
    return [head, ...lines].join('\n')
  }
  return head
}

export function boardBanner(s: { now: number; lastOkAt: number | null; error: string | null; polling: boolean }): string | null {
  if (s.lastOkAt == null) return null
  const age = agoWith(s.now - s.lastOkAt, ' 전')
  if (s.error) {
    const hint = s.error === 'network' ? '폰 Tailscale 확인'
      : s.error === 'orca_unavailable' ? '호스트의 Orca 확인'
      : s.error === 'unauthorized' ? '폰에서 다시 연결'
      : errorText(s.error)
    return `연결 끊김 · ${age} 화면 — ${hint}`
  }
  if (!s.polling) return `멈춤 · ${age} 화면 — 아무 제스처나 하면 갱신`
  return null
}

function itemHeader(item: StatusItem | undefined, detail: ItemDetail | null, now: number): string {
  const title = item?.title ?? ''
  const kind = detail?.prompt?.kind
  if (kind === 'approval' || (!kind && item?.state === 'blocked')) return `승인 요청 · ${title}`
  if (kind === 'question' || (!kind && item?.state === 'waiting')) return `질문 · ${title}`
  if (!item) return title
  if (item.state === 'working') return `작업 · ${title} · ${agoWith(now - item.since, '째', '방금 시작')}`
  return `완료 · ${title} · ${agoWith(now - item.updatedAt, ' 전')}`
}

const promptLines = (detail: ItemDetail | null) => (detail?.prompt ? wrap(detail.prompt.text, WRAP_COLS) : [])
export const messageLines = (detail: ItemDetail | null) => wrap(detail?.message || '(메시지 없음)', WRAP_COLS)
export const hasFullView = (detail: ItemDetail | null) => promptLines(detail).length > PROMPT_LINES
export const maxMessageOffset = (detail: ItemDetail | null) => Math.max(0, messageLines(detail).length - PAGE)
export const maxFullOffset = (detail: ItemDetail | null) => Math.max(0, promptLines(detail).length - FULL_PAGE)

/** Start index of a `size` window over `n` entries that keeps `cursor` visible. */
const windowStart = (cursor: number, n: number, size: number) =>
  Math.min(Math.max(0, cursor - size + 1), Math.max(0, n - size))

/** Item page. With a prompt `cursor` is the option (options.length = 전체 보기); without one it is the scroll offset. */
export function itemText(item: StatusItem | undefined, detail: ItemDetail | null, cursor: number, now: number): string {
  const head = fit(itemHeader(item, detail, now))
  if (!detail) return `${head}\n불러오는 중…`
  const p = detail.prompt
  if (!p) {
    const lines = messageLines(detail)
    const more = cursor + PAGE < lines.length
    const page = lines.slice(cursor, cursor + (more ? PAGE - 1 : PAGE))
    return [head, ...page, ...(more ? [`${' '.repeat(22)}▼ 스와이프로 더`] : [])].join('\n')
  }
  const all = promptLines(detail)
  const body = all.length > PROMPT_LINES ? [...all.slice(0, PROMPT_LINES), `(+${all.length - PROMPT_LINES}줄)`] : all
  if (p.readOnly) return [head, ...body, '', '여러 개 고르는 질문이에요 — Orca 앱에서 답하세요'].join('\n')
  const entries = p.options.map(o => (o.phoneOnly ? `${o.label} — Orca 앱에서만` : o.label))
  if (hasFullView(detail)) entries.push(FULL_VIEW)
  const start = windowStart(cursor, entries.length, OPTION_ROWS)
  const opts = entries.slice(start, start + OPTION_ROWS).map((label, j) => fit(marker(start + j === cursor) + label))
  return [head, ...body, '', ...opts].join('\n')
}

export function fullText(detail: ItemDetail | null, offset: number): string {
  const lines = promptLines(detail)
  const last = Math.min(offset + FULL_PAGE, lines.length)
  return [`${FULL_VIEW} (${offset + 1}–${last}/${lines.length})`, ...lines.slice(offset, last)].join('\n')
}

export function confirmText(item: StatusItem | undefined, detail: ItemDetail | null, optionIndex: number): string {
  const label = detail?.prompt?.options[optionIndex]?.label ?? ''
  const ask = wrap(promptLines(detail).join(' '), LINE_CELLS - 2).slice(0, 3).map(l => `  ${l}`)
  return ['이렇게 보낼까요?', '', fit(`  ${item?.title ?? ''}`), ...ask, fit(`  → ${label}`), '', '탭 = 보내기        더블탭 = 취소'].join('\n')
}

export const sentText = (label: string, title: string) => `보냄 · ${truncate(label, 40)}\n${fit(title)}\n\n아무 제스처 = 보드`

export function errorText(error: string): string {
  switch (error) {
    case 'orca_unavailable': return '호스트의 Orca가 꺼져 있어요'
    case 'network': return '브리지에 못 닿았어요 — 폰 Tailscale 확인'
    case 'unauthorized': return '연결이 풀렸어요 — 폰에서 다시 연결'
    case 'not_configured': return '폰의 Even 앱 → Orca Glance에서 연결하세요'
    case 'stale': return '이미 다른 곳에서 답했어요'
    case 'permanent_option': return '이건 Orca 앱에서 답하세요'
    default: return `오류: ${error}`
  }
}
