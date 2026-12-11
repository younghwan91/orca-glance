import type { AgentState, ItemDetail, Status, StatusItem } from './api'
import { truncate, wrap } from './text'

export const ICONS: Record<AgentState, string> = { blocked: '!', waiting: '?', working: '*', done: 'v' }
/** Cells per row after the 2-cell cursor marker (a line holds about 64 Latin cells). */
export const ROW_CELLS = 56
const ROW_MAX = ROW_CELLS
const WRAP_COLS = 58
const MORE = '… (more on phone)'
const PROMPT_LINES = 4
/** Rows under the header line that fit one 288px text container. */
export const BOARD_ROWS = 8
const OPTION_ROWS = 4

/** Start index of a `size` window over `n` items that keeps `cursor` visible. */
const windowStart = (cursor: number, n: number, size: number) =>
  Math.min(Math.max(0, cursor - size + 1), Math.max(0, n - size))

const marker = (on: boolean) => (on ? '> ' : '  ')

export function boardText(status: Status, cursor: number): string {
  const c = status.counts
  const n = status.items.length
  let head = `${ICONS.blocked}${c.blocked} ${ICONS.waiting}${c.waiting} ${ICONS.working}${c.working} ${ICONS.done}${c.done}`
  if (n === 0) return `${head}\nNothing running`
  if (n > BOARD_ROWS) head += `   ${cursor + 1}/${n}`
  const start = windowStart(cursor, n, BOARD_ROWS)
  const rows = status.items.slice(start, start + BOARD_ROWS).map((it, j) => {
    const i = start + j
    const dot = it.state === 'done' && it.unread ? '•' : ''
    return marker(i === cursor) + truncate(`${ICONS[it.state]}${dot} ${it.title} — ${it.summary}`, ROW_MAX)
  })
  return [head, ...rows].join('\n')
}

export function itemText(item: StatusItem | undefined, detail: ItemDetail | null, cursor: number): string {
  const title = item ? `${ICONS[item.state]} ${item.title}` : ''
  if (!detail) return `${title}\nLoading…`
  const p = detail.prompt
  if (!p) {
    const lines = wrap(detail.message || '(no message)', WRAP_COLS)
    const msg = lines.length > 8 ? [...lines.slice(0, 7), MORE] : lines
    return [title, ...msg].join('\n')
  }
  const all = wrap(p.text, WRAP_COLS)
  const body = all.length > PROMPT_LINES ? [...all.slice(0, PROMPT_LINES - 1), MORE] : all
  if (p.readOnly) return [title, ...body, '', 'Answer on phone'].join('\n')
  const start = windowStart(cursor, p.options.length, OPTION_ROWS)
  const opts = p.options.slice(start, start + OPTION_ROWS).map((o, j) => [o, start + j] as const).map(([o, i]) => marker(i === cursor) + truncate(o.phoneOnly ? `${o.label} (phone)` : o.label, ROW_MAX))
  return [title, ...body, '', ...opts].join('\n')
}

export function confirmText(item: StatusItem | undefined, label: string): string {
  return [`${item?.title ?? ''}`, '', `Send: ${truncate(label, ROW_MAX)}?`, '', 'tap = send   double-tap = back'].join('\n')
}

export function errorText(error: string): string {
  switch (error) {
    case 'orca_unavailable': return 'Orca offline'
    case 'network': return 'Bridge unreachable'
    case 'unauthorized': return 'Wrong token — set it on the phone'
    case 'not_configured': return 'Set bridge URL and token on the phone'
    default: return `Error: ${error}`
  }
}
