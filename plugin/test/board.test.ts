import { describe, it, expect } from 'vitest'
import { boardText, ICONS } from '../src/board'
import type { Status } from '../src/api'

const status: Status = {
  counts: { blocked: 1, waiting: 1, working: 1, done: 2 },
  items: [
    { id: 'a', state: 'blocked', title: 'Deploy', workspace: 'alpha', summary: 'Bash: npm run deploy', unread: true, updatedAt: 5 },
    { id: 'b', state: 'waiting', title: 'beta', workspace: 'beta', summary: 'Which strategy should I use for the next backtest run?', unread: false, updatedAt: 4 },
    { id: 'c', state: 'working', title: 'Backtest', workspace: 'gamma', summary: 'Step 3/5', unread: false, updatedAt: 3 },
    { id: 'd', state: 'done', title: 'Report', workspace: 'delta', summary: 'Report ready', unread: true, updatedAt: 2 },
    { id: 'e', state: 'done', title: 'Cleanup', workspace: 'eps', summary: 'Cleaned', unread: false, updatedAt: 1 },
  ],
}

describe('boardText', () => {
  it('puts counts on the first line', () => {
    expect(boardText(status, 0).split('\n')[0]).toBe(`${ICONS.blocked}1 ${ICONS.waiting}1 ${ICONS.working}1 ${ICONS.done}2`)
  })
  it('marks the cursor row and unread done rows', () => {
    const lines = boardText(status, 1).split('\n')
    expect(lines[1].startsWith('  ')).toBe(true)
    expect(lines[2].startsWith('> ')).toBe(true)
    expect(lines[4]).toContain('•')
    expect(lines[5]).not.toContain('•')
  })
  it('truncates each row to 40 code points after the marker', () => {
    const row = boardText(status, 0).split('\n')[2]
    expect([...row.slice(2)].length).toBeLessThanOrEqual(40)
    expect(row.endsWith('…')).toBe(true)
  })
  it('shows a window of 8 rows that follows the cursor', () => {
    const many = { ...status, items: Array.from({ length: 15 }, (_, i) => ({ ...status.items[2], id: `w${i}`, title: `T${i}` })) }
    const lines = boardText(many, 12).split('\n')
    expect(lines).toHaveLength(9)
    expect(lines[0]).toMatch(/13\/15$/)
    expect(lines.some(l => l.startsWith('> ') && l.includes('T12'))).toBe(true)
    expect(lines.some(l => l.includes('T0 '))).toBe(false)
  })
  it('says when nothing runs', () => {
    expect(boardText({ counts: { blocked: 0, waiting: 0, working: 0, done: 0 }, items: [] }, 0)).toContain('Nothing running')
  })
})
