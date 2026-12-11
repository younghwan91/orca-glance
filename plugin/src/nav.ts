import type { Answer, ItemDetail, Result, Status } from './api'

export type Screen =
  | { kind: 'board'; cursor: number }
  | { kind: 'item'; id: string; cursor: number }
  | { kind: 'confirm'; id: string; optionIndex: number }
  | { kind: 'notice'; text: string }

export type Event = 'up' | 'down' | 'click' | 'double' | 'long'
export type Effect = 'refresh' | 'exit' | { open: string } | { answer: Answer & { id: string } }
export type Ctx = { status: Status | null; detail: ItemDetail | null }

const BOARD: Screen = { kind: 'board', cursor: 0 }

/** Indexes of options the glasses may send, in display order. */
function selectable(detail: ItemDetail | null): number[] {
  const p = detail?.prompt
  if (!p || p.readOnly) return []
  return p.options.flatMap((o, i) => (o.phoneOnly ? [] : [i]))
}

/** Where the option cursor starts when an item opens. */
export function firstSelectable(detail: ItemDetail | null): number {
  return selectable(detail)[0] ?? 0
}

export function reduce(screen: Screen, ev: Event, ctx: Ctx): { screen: Screen; effect?: Effect } {
  switch (screen.kind) {
    case 'board': {
      const n = ctx.status?.items.length ?? 0
      if (ev === 'double') return { screen, effect: 'exit' }
      if (ev === 'long') return { screen, effect: 'refresh' }
      if (ev === 'up') return { screen: { kind: 'board', cursor: Math.max(0, screen.cursor - 1) } }
      if (ev === 'down') return { screen: { kind: 'board', cursor: Math.min(Math.max(0, n - 1), screen.cursor + 1) } }
      const it = ctx.status?.items[screen.cursor]
      if (!it) return { screen }
      return { screen: { kind: 'item', id: it.id, cursor: 0 }, effect: { open: it.id } }
    }
    case 'item': {
      if (ev === 'double') return { screen: BOARD, effect: 'refresh' }
      if (ev === 'long') return { screen, effect: { open: screen.id } }
      const sel = selectable(ctx.detail)
      if (sel.length === 0) return { screen }
      const pos = Math.max(0, sel.indexOf(screen.cursor))
      const cursor = sel.includes(screen.cursor) ? screen.cursor : sel[0]
      if (ev === 'up') return { screen: { ...screen, cursor: sel[Math.max(0, pos - 1)] } }
      if (ev === 'down') return { screen: { ...screen, cursor: sel[Math.min(sel.length - 1, pos + 1)] } }
      return { screen: { kind: 'confirm', id: screen.id, optionIndex: cursor } }
    }
    case 'confirm': {
      if (ev === 'double') return { screen: { kind: 'item', id: screen.id, cursor: screen.optionIndex } }
      if (ev !== 'click') return { screen }
      const p = ctx.detail?.prompt
      const opt = p?.options[screen.optionIndex]
      if (!p || p.readOnly || !opt || opt.phoneOnly) return { screen }
      return {
        screen: { kind: 'notice', text: 'Sending…' },
        effect: { answer: { id: screen.id, itemId: p.itemId, revision: p.revision, optionId: opt.id } },
      }
    }
    case 'notice':
      return { screen: BOARD, effect: 'refresh' }
  }
}

export function afterAnswer(r: Result<unknown>): Screen {
  if (r.ok) return { kind: 'notice', text: 'Sent' }
  const text = r.error === 'stale' ? 'Already answered'
    : r.error === 'permanent_option' ? 'Answer this one on the phone'
    : r.error === 'orca_unavailable' ? 'Orca offline — not sent'
    : r.error === 'network' ? 'Bridge unreachable — not sent'
    : `Not sent: ${r.error}`
  return { kind: 'notice', text }
}
