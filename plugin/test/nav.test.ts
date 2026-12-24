import { describe, it, expect } from 'vitest'
import { reduce, afterAnswer, firstSelectable, reselect, CONFIRM_GUARD_MS, type Screen, type Ctx } from '../src/nav'
import type { Status, ItemDetail } from '../src/api'

const NOW = 1_000_000
const status: Status = {
  counts: { blocked: 1, waiting: 0, working: 1, done: 0 },
  items: [
    { id: 'a', state: 'blocked', title: 'Deploy', workspace: 'alpha', summary: 's', unread: false, updatedAt: 2, since: 2 },
    { id: 'c', state: 'working', title: 'Backtest', workspace: 'gamma', summary: 's', unread: false, updatedAt: 1, since: 1 },
  ],
}
const long = Array.from({ length: 14 }, (_, i) => `line ${i}`).join('\n')
const approval: ItemDetail = {
  message: '',
  prompt: { kind: 'approval', itemId: 'ap1', revision: 4, text: long, readOnly: false, options: [
    { id: 'allowForSession', label: 'Allow for session', phoneOnly: true },
    { id: 'allow', label: 'Allow', phoneOnly: false },
    { id: 'deny', label: 'Deny', phoneOnly: false },
  ] },
}
const short: ItemDetail = { message: '', prompt: { ...approval.prompt!, text: 'short' } }
const readOnly: ItemDetail = { message: '', prompt: { kind: 'question', itemId: 'q', revision: 1, text: 'Setup', readOnly: true, options: [] } }
const msg: ItemDetail = { message: Array.from({ length: 30 }, (_, i) => `m${i}`).join('\n'), prompt: null }
const ctx = (detail: ItemDetail | null = approval, now = NOW): Ctx => ({ status, detail, now })
const FULL = 3 // options.length: the "전체 보기" entry

describe('board', () => {
  const board: Screen = { kind: 'board', cursor: 0 }
  it('moves within bounds', () => {
    expect(reduce(board, 'down', ctx()).screen).toEqual({ kind: 'board', cursor: 1 })
    expect(reduce({ kind: 'board', cursor: 1 }, 'down', ctx()).screen).toEqual({ kind: 'board', cursor: 1 })
  })
  it('opens the selected item', () => {
    const r = reduce(board, 'click', ctx())
    expect(r.screen).toEqual({ kind: 'item', id: 'a', cursor: 0 })
    expect(r.effect).toEqual({ open: 'a' })
  })
  it('double-tap exits, long-press refreshes', () => {
    expect(reduce(board, 'double', ctx()).effect).toBe('exit')
    expect(reduce(board, 'long', ctx()).effect).toBe('refresh')
  })
})

describe('item with a prompt', () => {
  it('skips phone-only options and reaches the full-view entry', () => {
    expect(reduce({ kind: 'item', id: 'a', cursor: 1 }, 'up', ctx()).screen).toEqual({ kind: 'item', id: 'a', cursor: 1 })
    expect(reduce({ kind: 'item', id: 'a', cursor: 2 }, 'down', ctx()).screen).toEqual({ kind: 'item', id: 'a', cursor: FULL })
  })
  it('has no full-view entry when the text fits', () => {
    expect(reduce({ kind: 'item', id: 'a', cursor: 2 }, 'down', ctx(short)).screen).toEqual({ kind: 'item', id: 'a', cursor: 2 })
  })
  it('click on an option goes to a guarded confirm', () => {
    expect(reduce({ kind: 'item', id: 'a', cursor: 2 }, 'click', ctx()).screen).toEqual({ kind: 'confirm', id: 'a', optionIndex: 2, at: NOW })
  })
  it('click on full view opens the scroll page', () => {
    expect(reduce({ kind: 'item', id: 'a', cursor: FULL }, 'click', ctx()).screen).toEqual({ kind: 'full', id: 'a', offset: 0 })
  })
  it('a cursor on a phone-only option confirms the first sendable one', () => {
    expect(reduce({ kind: 'item', id: 'a', cursor: 0 }, 'click', ctx()).screen).toMatchObject({ kind: 'confirm', optionIndex: 1 })
  })
  it('read-only has no confirm', () => {
    const s: Screen = { kind: 'item', id: 'q', cursor: 0 }
    expect(reduce(s, 'click', ctx(readOnly)).screen).toEqual(s)
  })
  it('double-tap returns to the board', () => {
    expect(reduce({ kind: 'item', id: 'a', cursor: 1 }, 'double', ctx()).screen).toEqual({ kind: 'board', cursor: 0 })
  })
})

describe('item without a prompt', () => {
  it('scrolls the message with swipes, bounded', () => {
    expect(reduce({ kind: 'item', id: 'c', cursor: 0 }, 'down', ctx(msg)).screen).toEqual({ kind: 'item', id: 'c', cursor: 1 })
    expect(reduce({ kind: 'item', id: 'c', cursor: 0 }, 'up', ctx(msg)).screen).toEqual({ kind: 'item', id: 'c', cursor: 0 })
    expect(reduce({ kind: 'item', id: 'c', cursor: 21 }, 'down', ctx(msg)).screen).toEqual({ kind: 'item', id: 'c', cursor: 21 })
  })
})

describe('full view', () => {
  it('scrolls and goes back to the full-view entry', () => {
    expect(reduce({ kind: 'full', id: 'a', offset: 0 }, 'down', ctx()).screen).toEqual({ kind: 'full', id: 'a', offset: 1 })
    expect(reduce({ kind: 'full', id: 'a', offset: 0 }, 'double', ctx()).screen).toEqual({ kind: 'item', id: 'a', cursor: FULL })
  })
})

describe('confirm', () => {
  const c: Screen = { kind: 'confirm', id: 'a', optionIndex: 1, at: NOW }
  it('ignores taps right after it opens', () => {
    expect(reduce(c, 'click', ctx(approval, NOW + CONFIRM_GUARD_MS - 1)).screen).toEqual(c)
    expect(reduce(c, 'double', ctx(approval, NOW + 100)).screen).toEqual(c)
  })
  it('click after the guard sends the answer', () => {
    const r = reduce(c, 'click', ctx(approval, NOW + CONFIRM_GUARD_MS))
    expect(r.effect).toEqual({ answer: { id: 'a', itemId: 'ap1', revision: 4, optionId: 'allow' } })
    expect(r.screen).toEqual({ kind: 'notice', text: '보내는 중…' })
  })
  it('only a tap sends', () => {
    for (const ev of ['up', 'down', 'long', 'double'] as const) expect(reduce(c, ev, ctx(approval, NOW + 1000)).effect, ev).toBeUndefined()
  })
  it('never sends a phone-only option', () => {
    expect(reduce({ ...c, optionIndex: 0 }, 'click', ctx(approval, NOW + 1000)).effect).toBeUndefined()
  })
  it('double-tap after the guard cancels back to the item', () => {
    expect(reduce(c, 'double', ctx(approval, NOW + 1000)).screen).toEqual({ kind: 'item', id: 'a', cursor: 1 })
  })
})

describe('afterAnswer', () => {
  it('stale answer returns to board', () => {
    const s = afterAnswer({ ok: false, error: 'stale' }, 'Allow', 'Deploy')
    expect(s).toEqual({ kind: 'notice', text: '안 보냄 · 이미 다른 곳에서 답했어요' })
    expect(reduce(s, 'click', ctx()).screen).toEqual({ kind: 'board', cursor: 0 })
  })
  it('an unknown outcome does not claim "not sent"', () => {
    expect(afterAnswer({ ok: false, error: 'answer_unknown' }, 'Allow', 'Deploy')).toEqual({ kind: 'notice', text: '전달됐는지 몰라요 — 보드에서 확인' })
  })
  it('reports what was sent', () => expect(afterAnswer({ ok: true, data: {} }, 'Allow', 'Deploy')).toMatchObject({ kind: 'notice', text: expect.stringContaining('보냄 · Allow') }))
})

describe('firstSelectable', () => {
  it('skips phone-only options', () => expect(firstSelectable(approval)).toBe(1))
  it('is 0 when nothing is selectable', () => expect(firstSelectable(readOnly)).toBe(0))
})

describe('reselect', () => {
  it('keeps the cursor on the same item after a re-sort', () => {
    const next: Status = { ...status, items: [status.items[1], status.items[0]] }
    expect(reselect(status, next, 0)).toBe(1)
  })
  it('clamps when the item is gone', () => {
    const next: Status = { ...status, items: [status.items[1]] }
    expect(reselect(status, next, 0)).toBe(0)
  })
})
