import { describe, it, expect } from 'vitest'
import { reduce, afterAnswer, firstSelectable, type Screen, type Ctx } from '../src/nav'
import { errorText, itemText } from '../src/board'
import type { Status, ItemDetail } from '../src/api'

const status: Status = {
  counts: { blocked: 1, waiting: 0, working: 1, done: 0 },
  items: [
    { id: 'a', state: 'blocked', title: 'Deploy', workspace: 'alpha', summary: 's', unread: false, updatedAt: 2 },
    { id: 'c', state: 'working', title: 'Backtest', workspace: 'gamma', summary: 's', unread: false, updatedAt: 1 },
  ],
}
const approval: ItemDetail = {
  message: '',
  prompt: { kind: 'approval', itemId: 'ap1', revision: 4, text: 'Run Bash\nnpm run deploy', readOnly: false, options: [
    { id: 'allow_always', label: 'Always allow', phoneOnly: true },
    { id: 'allow_once', label: 'Allow', phoneOnly: false },
    { id: 'reject_once', label: 'Deny', phoneOnly: false },
  ] },
}
const readOnly: ItemDetail = { message: '', prompt: { kind: 'question', itemId: 'q', revision: 1, text: 'Setup', readOnly: true, options: [] } }
const ctx = (detail: ItemDetail | null = approval): Ctx => ({ status, detail })

describe('board', () => {
  const board: Screen = { kind: 'board', cursor: 0 }
  it('moves the cursor within bounds', () => {
    expect(reduce(board, 'down', ctx()).screen).toEqual({ kind: 'board', cursor: 1 })
    expect(reduce({ kind: 'board', cursor: 1 }, 'down', ctx()).screen).toEqual({ kind: 'board', cursor: 1 })
    expect(reduce(board, 'up', ctx()).screen).toEqual({ kind: 'board', cursor: 0 })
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
  it('click on an empty board does nothing', () => {
    expect(reduce(board, 'click', { status: { ...status, items: [] }, detail: null }).screen).toEqual(board)
  })
})

describe('item', () => {
  it('skips phone-only options when moving', () => {
    const s: Screen = { kind: 'item', id: 'a', cursor: 1 }
    expect(reduce(s, 'up', ctx()).screen).toEqual(s)
    expect(reduce(s, 'down', ctx()).screen).toEqual({ kind: 'item', id: 'a', cursor: 2 })
  })
  it('a cursor on a phone-only option confirms the first sendable one', () => {
    expect(reduce({ kind: 'item', id: 'a', cursor: 0 }, 'click', ctx()).screen).toEqual({ kind: 'confirm', id: 'a', optionIndex: 1 })
  })
  it('click goes to confirm', () => {
    expect(reduce({ kind: 'item', id: 'a', cursor: 2 }, 'click', ctx()).screen).toEqual({ kind: 'confirm', id: 'a', optionIndex: 2 })
  })
  it('readOnly has no confirm', () => {
    const s: Screen = { kind: 'item', id: 'q', cursor: 0 }
    expect(reduce(s, 'click', ctx(readOnly)).screen).toEqual(s)
  })
  it('double-tap returns to the board', () => {
    expect(reduce({ kind: 'item', id: 'a', cursor: 1 }, 'double', ctx()).screen).toEqual({ kind: 'board', cursor: 0 })
  })
})

describe('confirm', () => {
  it('click sends the answer', () => {
    const r = reduce({ kind: 'confirm', id: 'a', optionIndex: 1 }, 'click', ctx())
    expect(r.effect).toEqual({ answer: { id: 'a', itemId: 'ap1', revision: 4, optionId: 'allow_once' } })
    expect(r.screen).toEqual({ kind: 'notice', text: 'Sending…' })
  })
  it('never sends a phone-only option', () => {
    const r = reduce({ kind: 'confirm', id: 'a', optionIndex: 0 }, 'click', ctx())
    expect(r.effect).toBeUndefined()
  })
  it('double-tap goes back to the item', () => {
    expect(reduce({ kind: 'confirm', id: 'a', optionIndex: 1 }, 'double', ctx()).screen).toEqual({ kind: 'item', id: 'a', cursor: 1 })
  })
})

describe('afterAnswer', () => {
  it('stale answer returns to board', () => {
    const s = afterAnswer({ ok: false, error: 'stale' })
    expect(s).toEqual({ kind: 'notice', text: 'Already answered' })
    expect(reduce(s, 'click', ctx()).screen).toEqual({ kind: 'board', cursor: 0 })
  })
  it('reports success', () => expect(afterAnswer({ ok: true, data: { ok: true } })).toEqual({ kind: 'notice', text: 'Sent' }))
})

describe('texts', () => {
  it('orca_unavailable → Orca offline', () => expect(errorText('orca_unavailable')).toBe('Orca offline'))
  it('unauthorized asks for the token', () => expect(errorText('unauthorized')).toContain('token'))
  it('item text lists options with phone-only marked and the cursor', () => {
    const t = itemText(status.items[0], approval, 1)
    expect(t).toContain('npm run deploy')
    expect(t).toContain('▸ Allow')
    expect(t).toContain('Always allow (phone)')
  })
  it('read-only prompt says answer on phone', () => {
    expect(itemText(status.items[0], readOnly, 0)).toContain('Answer on phone')
  })
})

describe('firstSelectable', () => {
  it('skips phone-only options', () => expect(firstSelectable(approval)).toBe(1))
  it('is 0 when nothing is selectable', () => expect(firstSelectable(readOnly)).toBe(0))
})
