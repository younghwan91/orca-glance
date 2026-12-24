// Everything the glasses show, as text. Korean copy; tool names, commands and
// agent-written labels stay as they are. Measured in the simulator: a line holds
// 58 cells (29 Hangul) and the screen shows 10 lines.
import type { AgentState, ItemDetail, Status, StatusItem } from './api'
import { clean, cleanMarked, linesThatFit, MAX_BYTES, truncate, wrap } from './text'

/**
 * Icons, all from the glyphs the glasses font draws (RENDERABLE in text.ts):
 * ▲ approval  ◆ question  ▶ working  ● done, unread  ○ done, read.
 */
export const ICON = {
  approval: '▲', question: '◆', working: '▶', fresh: '●', done: '○', calm: '◎',
  more: '▼', full: '¶', alert: '※', paused: '■', sent: '→',
} as const
const NUM = [...'①②③④⑤⑥⑦⑧⑨']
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
const INDENT = ' '.repeat(5)
export const FULL_VIEW = `${ICON.full} 전체 보기`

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

function iconOf(it: StatusItem): string {
  if (it.prompt === 'question') return ICON.question
  if (it.prompt === 'approval') return ICON.approval
  if (it.state === 'blocked') return ICON.approval
  if (it.state === 'waiting') return ICON.question
  if (it.state === 'working') return ICON.working
  return it.unread ? ICON.fresh : ICON.done
}

function rowLines(it: StatusItem, selected: boolean, now: number): string[] {
  const head = `${marker(selected)}${iconOf(it)} ${clean(it.title)}`
  if (needsYou(it)) return [fit(head), fit(INDENT + cleanMarked(it.summary))]
  const when = it.state === 'working' ? agoWith(now - it.since, '째', '방금 시작') : agoWith(now - it.updatedAt, ' 전')
  return [fit(`${head} · ${when}`)]
}

/** `응답 필요 2 · ▲1 ◆1 ▶3 ●1 ○2` — only the kinds that are present. */
function headerLine(status: Status): string {
  const by = (f: (i: StatusItem) => boolean) => status.items.filter(f).length
  const c = status.counts
  const fresh = status.unreadDone ?? by(i => i.state === 'done' && i.unread)
  const parts: [string, number][] = [
    [ICON.approval, by(i => iconOf(i) === ICON.approval)],
    [ICON.question, by(i => iconOf(i) === ICON.question)],
    [ICON.working, c.working],
    [ICON.fresh, fresh],
    [ICON.done, c.done - fresh],
  ]
  const tally = parts.filter(([, n]) => n > 0).map(([g, n]) => `${g}${n}`).join(' ')
  const need = c.blocked + c.waiting
  const lead = need ? `응답 필요 ${need}` : `${ICON.calm} 확인할 것 없음`
  return tally ? `${lead} · ${tally}` : lead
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
    if (end < n) lines.push(`${' '.repeat(24)}${ICON.more} ${n - end}개 더`)
    return [head, ...lines].join('\n')
  }
  return head
}

export function boardBanner(s: { now: number; lastOkAt: number | null; error: string | null; polling: boolean }): string | null {
  if (s.lastOkAt == null) return null
  const age = agoWith(s.now - s.lastOkAt, ' 전')
  if (s.error) {
    const hint = s.error === 'network' || s.error === 'http_502' ? '폰 Tailscale·브리지 확인'
      : s.error === 'orca_unavailable' ? '호스트의 Orca 확인'
      : s.error === 'unauthorized' ? '폰에서 다시 연결'
      : errorText(s.error)
    return `${ICON.alert} 연결 끊김 · ${age} 화면 — ${hint}`
  }
  if (!s.polling) return `${ICON.paused} 멈춤 · ${age} 화면 — 아무 제스처나 하면 갱신`
  return null
}

function itemHeader(item: StatusItem | undefined, detail: ItemDetail | null, now: number): string {
  const title = clean(item?.title ?? '')
  const kind = detail?.prompt?.kind
  if (kind === 'approval' || (!kind && item?.state === 'blocked')) return `${ICON.approval} 승인 요청 · ${title}`
  if (kind === 'question' || (!kind && item?.state === 'waiting')) return `${ICON.question} 질문 · ${title}`
  if (!item) return title
  if (item.state === 'working') return `${ICON.working} 작업 중 · ${title} · ${agoWith(now - item.since, '째', '방금 시작')}`
  return `${ICON.done} 완료 · ${title} · ${agoWith(now - item.updatedAt, ' 전')}`
}

const promptLines = (detail: ItemDetail | null) => (detail?.prompt ? wrap(cleanMarked(detail.prompt.text), WRAP_COLS) : [])
export const messageLines = (detail: ItemDetail | null) => wrap(clean(detail?.message ?? '') || '(메시지 없음)', WRAP_COLS)
export const hasFullView = (detail: ItemDetail | null) => promptLines(detail).length > PROMPT_LINES
/** Bytes left for a scrolling page after its header (at most 58 one-cell, 3-byte glyphs and a newline). */
const PAGE_BYTES = MAX_BYTES - LINE_CELLS * 3 - 1
/** Bytes of the "스와이프로 더" footer line, rounded up. */
const FOOTER_BYTES = 50
/** First offset from which the page reaches the last line, by lines and by bytes. */
function maxOffset(lines: string[], page: number): number {
  let o = Math.max(0, lines.length - page)
  while (o < lines.length - 1 && o + linesThatFit(lines, o, page, PAGE_BYTES) < lines.length) o++
  return o
}
export const maxMessageOffset = (detail: ItemDetail | null) => maxOffset(messageLines(detail), PAGE)
export const maxFullOffset = (detail: ItemDetail | null) => maxOffset(promptLines(detail), FULL_PAGE)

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
    const more = cursor + linesThatFit(lines, cursor, PAGE, PAGE_BYTES) < lines.length
    const size = more ? linesThatFit(lines, cursor, PAGE - 1, PAGE_BYTES - FOOTER_BYTES) : lines.length
    const page = lines.slice(cursor, cursor + size)
    return [head, ...page, ...(more ? [`${' '.repeat(22)}${ICON.more} 스와이프로 더`] : [])].join('\n')
  }
  const all = promptLines(detail)
  const body = all.length > PROMPT_LINES ? [...all.slice(0, PROMPT_LINES), `(+${all.length - PROMPT_LINES}줄)`] : all
  if (p.readOnly) {
    const full = hasFullView(detail) ? [`${marker(true)}${FULL_VIEW}`] : []
    return [head, ...body, '', ...full, `${ICON.alert} 안경에서 못 답하는 질문이에요 — 폰에서 답하세요`].join('\n')
  }
  const entries = p.options.map((o, i) => `${NUM[i] ?? `${i + 1}.`} ${cleanMarked(o.label)}${o.phoneOnly ? ' — 폰에서만' : ''}`)
  if (hasFullView(detail)) entries.push(FULL_VIEW)
  const start = windowStart(cursor, entries.length, OPTION_ROWS)
  const opts = entries.slice(start, start + OPTION_ROWS).map((label, j) => fit(marker(start + j === cursor) + label))
  return [head, ...body, '', ...opts].join('\n')
}

export function fullText(detail: ItemDetail | null, offset: number): string {
  const lines = promptLines(detail)
  const last = offset + linesThatFit(lines, offset, FULL_PAGE, PAGE_BYTES)
  return [`${FULL_VIEW} (${offset + 1}–${last}/${lines.length})`, ...lines.slice(offset, last)].join('\n')
}

export function confirmText(item: StatusItem | undefined, detail: ItemDetail | null, optionIndex: number): string {
  const label = cleanMarked(detail?.prompt?.options[optionIndex]?.label ?? '')
  const all = wrap(promptLines(detail).join(' '), LINE_CELLS - 2)
  const ask = all.slice(0, 3).map(l => `  ${l}`)
  if (all.length > 3) ask.push(`  (+${all.length - 3}줄)`)
  return ['이렇게 보낼까요?', '', fit(`  ${clean(item?.title ?? '')}`), ...ask, fit(`  ${ICON.sent} ${NUM[optionIndex] ?? ''} ${label}`), '', '탭 = 보내기        더블탭 = 취소'].join('\n')
}

export const sentText = (label: string, title: string) => `${ICON.sent} 보냄 · ${truncate(clean(label), 40)}\n${fit(clean(title))}\n\n아무 제스처 = 보드`

export function errorText(error: string): string {
  switch (error) {
    case 'orca_unavailable': return '호스트의 Orca가 꺼져 있어요'
    case 'orca_error': return 'Orca 응답이 이상해요 — 브리지 로그 확인'
    case 'bad_reply': return '브리지가 아닌 곳이 답했어요 — 주소 확인'
    case 'http_502': // tailscale serve is up, the bridge behind it is not
    case 'network': return '브리지에 못 닿았어요 — 폰 Tailscale·브리지 확인'
    case 'unauthorized': return '연결이 풀렸어요 — 폰에서 다시 연결'
    case 'not_configured': return '폰의 Even 앱 → Orca Glance에서 연결하세요'
    case 'stale': return '이미 다른 곳에서 답했어요'
    case 'permanent_option': return '이건 Orca 앱에서 답하세요'
    case 'answer_unknown': return '전달됐는지 몰라요 — 보드에서 확인'
    case 'bad_path': return '잘못된 요청이에요'
    default: return `오류: ${error}`
  }
}
