import type { Answer, ItemDetail, Result, Status } from './api'
import { errorText, hasFullView, maxFullOffset, maxMessageOffset, sentText } from './board'

export type Screen =
  | { kind: 'board'; cursor: number }
  | { kind: 'item'; id: string; cursor: number }
  | { kind: 'full'; id: string; offset: number }
  | { kind: 'confirm'; id: string; optionIndex: number; at: number }
  | { kind: 'notice'; text: string }

export type Event = 'up' | 'down' | 'click' | 'double' | 'long'
export type Effect = 'refresh' | 'exit' | { open: string } | { answer: Answer & { id: string } }
export type Ctx = { status: Status | null; detail: ItemDetail | null; now: number }

/** Taps this soon after the confirm page opens are ignored, so a fast double tap can't send or cancel. */
export const CONFIRM_GUARD_MS = 400

const BOARD: Screen = { kind: 'board', cursor: 0 }
const clamp = (v: number, lo: number, hi: number) => Math.min(hi, Math.max(lo, v))

/** Indexes of options the glasses may send, in display order. */
function selectable(detail: ItemDetail | null): number[] {
  const p = detail?.prompt
  if (!p || p.readOnly) return []
  return p.options.flatMap((o, i) => (o.phoneOnly ? [] : [i]))
}

/** Cursor stops on an item page: sendable options, then 전체 보기 (index options.length) when the text is cut. */
function stops(detail: ItemDetail | null): number[] {
  const p = detail?.prompt
  if (!p) return []
  return hasFullView(detail) ? [...selectable(detail), p.options.length] : selectable(detail)
}

/** Where the option cursor starts when an item opens. */
export function firstSelectable(detail: ItemDetail | null): number {
  return stops(detail)[0] ?? 0
}

/** Board cursor after a refresh: stay on the same item even if the order changed. */
export function reselect(prev: Status | null, next: Status, cursor: number): number {
  const id = prev?.items[cursor]?.id
  const i = id ? next.items.findIndex(it => it.id === id) : -1
  return i >= 0 ? i : clamp(cursor, 0, Math.max(0, next.items.length - 1))
}

export function reduce(screen: Screen, ev: Event, ctx: Ctx): { screen: Screen; effect?: Effect } {
  switch (screen.kind) {
    case 'board': {
      const n = ctx.status?.items.length ?? 0
      if (ev === 'double') return { screen, effect: 'exit' }
      if (ev === 'long') return { screen, effect: 'refresh' }
      if (ev === 'up') return { screen: { kind: 'board', cursor: Math.max(0, screen.cursor - 1) } }
      if (ev === 'down') return { screen: { kind: 'board', cursor: clamp(screen.cursor + 1, 0, Math.max(0, n - 1)) } }
      const it = ctx.status?.items[screen.cursor]
      if (!it) return { screen }
      return { screen: { kind: 'item', id: it.id, cursor: 0 }, effect: { open: it.id } }
    }
    case 'item': {
      if (ev === 'double') return { screen: BOARD, effect: 'refresh' }
      if (ev === 'long') return { screen, effect: { open: screen.id } }
      const d = ctx.detail
      if (!d) return { screen }
      if (!d.prompt) {
        // message page: swipes scroll
        const max = maxMessageOffset(d)
        if (ev === 'up') return { screen: { ...screen, cursor: clamp(screen.cursor - 1, 0, max) } }
        if (ev === 'down') return { screen: { ...screen, cursor: clamp(screen.cursor + 1, 0, max) } }
        return { screen }
      }
      const st = stops(d)
      if (st.length === 0) return { screen }
      const cursor = st.includes(screen.cursor) ? screen.cursor : st[0]
      const pos = st.indexOf(cursor)
      if (ev === 'up') return { screen: { ...screen, cursor: st[Math.max(0, pos - 1)] } }
      if (ev === 'down') return { screen: { ...screen, cursor: st[Math.min(st.length - 1, pos + 1)] } }
      if (cursor === d.prompt.options.length) return { screen: { kind: 'full', id: screen.id, offset: 0 } }
      return { screen: { kind: 'confirm', id: screen.id, optionIndex: cursor, at: ctx.now } }
    }
    case 'full': {
      const max = maxFullOffset(ctx.detail)
      if (ev === 'up') return { screen: { ...screen, offset: clamp(screen.offset - 1, 0, max) } }
      if (ev === 'down') return { screen: { ...screen, offset: clamp(screen.offset + 1, 0, max) } }
      if (ev === 'double' || ev === 'click') {
        return { screen: { kind: 'item', id: screen.id, cursor: ctx.detail?.prompt?.options.length ?? 0 } }
      }
      return { screen }
    }
    case 'confirm': {
      if (ctx.now - screen.at < CONFIRM_GUARD_MS) return { screen }
      if (ev === 'double') return { screen: { kind: 'item', id: screen.id, cursor: screen.optionIndex } }
      if (ev !== 'click') return { screen }
      const p = ctx.detail?.prompt
      const opt = p?.options[screen.optionIndex]
      if (!p || p.readOnly || !opt || opt.phoneOnly) return { screen }
      return {
        screen: { kind: 'notice', text: '보내는 중…' },
        effect: { answer: { id: screen.id, itemId: p.itemId, revision: p.revision, optionId: opt.id } },
      }
    }
    case 'notice':
      return { screen: BOARD, effect: 'refresh' }
  }
}

export function afterAnswer(r: Result<unknown>, label: string, title: string): Screen {
  if (r.ok) return { kind: 'notice', text: sentText(label, title) }
  if (r.error === 'answer_unknown') return { kind: 'notice', text: errorText(r.error) }
  return { kind: 'notice', text: `안 보냄 · ${errorText(r.error)}` }
}
