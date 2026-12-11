import type { AgentState, ItemDetail, Status, StatusItem } from './api'
import { truncate, wrap } from './text'

export const ICONS: Record<AgentState, string> = { blocked: '!', waiting: '?', working: '>', done: 'v' }
const ROW_MAX = 40
const WRAP_COLS = 44
const PROMPT_LINES = 5

const marker = (on: boolean) => (on ? '▸ ' : '  ')

export function boardText(status: Status, cursor: number): string {
  const c = status.counts
  const head = `${ICONS.blocked}${c.blocked} ${ICONS.waiting}${c.waiting} ${ICONS.working}${c.working} ${ICONS.done}${c.done}`
  if (status.items.length === 0) return `${head}\nNothing running`
  const rows = status.items.map((it, i) => {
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
    const msg = wrap(detail.message || '(no message)', WRAP_COLS).slice(0, 8)
    return [title, ...msg].join('\n')
  }
  const body = wrap(p.text, WRAP_COLS).slice(0, PROMPT_LINES)
  if (p.readOnly) return [title, ...body, '', 'Answer on phone'].join('\n')
  const opts = p.options.map((o, i) => marker(i === cursor) + truncate(o.phoneOnly ? `${o.label} (phone)` : o.label, ROW_MAX))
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
