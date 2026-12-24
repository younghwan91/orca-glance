import { describe, it, expect } from 'vitest'
import { toStatus, pendingPrompt, lastMessage } from '../src/model.js'
import ps from './fixtures/ps.json'
import approval from './fixtures/history-approval.json'
import question from './fixtures/history-question.json'
import multi from './fixtures/history-multi.json'

const HOUR = 3_600_000
const now = 1 + 24 * HOUR + 10 // the 'Old' item (updatedAt 1) is just past 24 h

describe('toStatus', () => {
  const s = toStatus(ps, now)
  it('keeps main chat agents only, drops done older than 24 h', () => {
    expect(s.items.map(i => i.id)).toEqual(['s-blocked', 's-waiting', 's-working', 's-done-unread', 's-done-read'])
  })
  it('counts by state', () => {
    expect(s.counts).toEqual({ blocked: 1, waiting: 1, working: 1, done: 2 })
  })
  it('counts agents beyond the rows it sends', () => {
    const agents = Array.from({ length: 25 }, (_, i) => ({ paneKey: `structured-agent-session-d${i}:x`, state: 'done', updatedAt: now }))
    const s = toStatus({ worktrees: [{ path: '/w', unread: true, agents }] }, now)
    expect(s.items).toHaveLength(20)
    expect(s).toMatchObject({ counts: { done: 25 }, unreadDone: 25 })
  })
  it('builds title, workspace, summary', () => {
    expect(s.items[0]).toMatchObject({ title: 'Deploy alpha', workspace: 'alpha', summary: 'Bash: npm run deploy', unread: true })
    expect(s.items[1]).toMatchObject({ title: 'beta', summary: 'Which strategy should I use?' })
  })
  it('carries when the current state started', () => {
    const w = { worktrees: [{ path: '/w', agents: [{ paneKey: 'structured-agent-session-k:x', parentPaneKey: null, state: 'working', lastAssistantMessage: 'm', updatedAt: now, stateStartedAt: now - 240_000 }] }] }
    expect(toStatus(w, now).items[0].since).toBe(now - 240_000)
  })
  it('fills an empty summary for agents waiting on the user', () => {
    const q = { worktrees: [{ path: '/w', agents: [{ paneKey: 'structured-agent-session-q:x', parentPaneKey: null, state: 'blocked', lastAssistantMessage: '', toolName: null, updatedAt: now }] }] }
    expect(toStatus(q, now).items[0].summary).toBe('답을 기다려요')
  })
  it('caps at 20 rows, needs-you first', () => {
    const many = { worktrees: [{ path: '/w', unread: false, agents: Array.from({ length: 30 }, (_, i) => ({
      paneKey: `structured-agent-session-d${i}:x`, parentPaneKey: null, state: i === 29 ? 'waiting' : 'done', lastAssistantMessage: 'm', updatedAt: now - i,
    })) }] }
    const r = toStatus(many, now)
    expect(r.items).toHaveLength(20)
    expect(r.items[0].id).toBe('d29')
    expect(r.counts.done).toBe(29)
  })
  it('truncates long summaries to 200 code points', () => {
    const long = { worktrees: [{ path: '/w', agents: [{ paneKey: 'structured-agent-session-l:x', parentPaneKey: null, state: 'done', lastAssistantMessage: '가'.repeat(500), updatedAt: now }] }] }
    expect([...toStatus(long, now).items[0].summary].length).toBe(200)
  })
})

describe('pendingPrompt', () => {
  it('parses an approval and marks permanent options phone-only', () => {
    expect(pendingPrompt(approval)).toEqual({
      kind: 'approval', itemId: 'ap1', revision: 4, text: 'Run Bash\nnpm run deploy', readOnly: false,
      options: [
        { id: 'allow', label: 'Allow', phoneOnly: false },
        { id: 'allowForSession', label: 'Allow for this session', phoneOnly: true },
        { id: 'deny', label: 'Deny', phoneOnly: false },
      ],
    })
  })
  it('treats approval options without a one-time intent as phone-only', () => {
    const h = { page: { items: [{ itemId: 'a', revision: 1, body: { kind: 'approval', title: 't', options: [
      { id: 'always', label: 'Always' }, { id: 'ok', label: 'OK', intent: 'allow_once' }, { id: 'never', label: 'Never', intent: 'reject_always' },
    ], resolution: { state: 'pending' } } }] } }
    expect(pendingPrompt(h)!.options.map(o => o.phoneOnly)).toEqual([true, false, true])
  })
  it('parses a single question', () => {
    expect(pendingPrompt(question)).toMatchObject({ kind: 'question', itemId: 'q1', revision: 2, text: 'Which strategy?', readOnly: false, options: [{ id: 'a', label: 'Strategy A', phoneOnly: false }, { id: 'b', label: 'Strategy B', phoneOnly: false }] })
  })
  it('one-entry questions list carries questionId and its options', () => {
    const one = { page: { items: [{ itemId: 'q3', revision: 1, body: { kind: 'question', question: '', options: [],
      questions: [{ id: 'qa', question: 'Pick one', multiSelect: false, options: [{ id: 'o1', label: 'One' }] }], resolution: { state: 'pending' } } }] } }
    expect(pendingPrompt(one)).toMatchObject({ questionId: 'qa', text: 'Pick one', options: [{ id: 'o1', label: 'One', phoneOnly: false }] })
  })
  it('multi-question is readOnly', () => {
    const p = pendingPrompt(multi)!
    expect(p.readOnly).toBe(true)
    expect(p.text).toContain('Name?')
  })
  it('returns null when the item state is resolved and Orca sends no actionable list', () => {
    const resolved: any = structuredClone(question)
    delete resolved.page.actionablePromptIds
    resolved.page.items[0].body.resolution.state = 'answered'
    expect(pendingPrompt(resolved)).toBeNull()
  })
  it('trusts actionablePromptIds over a stale pending state when Orca sends the list', () => {
    const h = structuredClone(question)
    h.page.actionablePromptIds = []
    h.page.items[0].body.resolution.state = 'pending'
    expect(pendingPrompt(h)).toBeNull()
  })
  it('falls back to the item state when Orca sends no actionable list', () => {
    const h: any = structuredClone(question)
    delete h.page.actionablePromptIds
    h.page.items[0].body.resolution.state = 'pending'
    expect(pendingPrompt(h)).toMatchObject({ itemId: 'q1' })
  })
  it('ignores unknown item kinds', () => {
    expect(pendingPrompt({ page: { items: [{ itemId: 'z', revision: 1, body: { kind: 'mystery' } }] } })).toBeNull()
  })
})

describe('lastMessage', () => {
  it('returns the newest assistant text', () => {
    expect(lastMessage(approval)).toBe('I will deploy now.')
  })
})

describe('multi-select', () => {
  it('a single question that takes several answers is read-only', () => {
    const history = { page: { fence: 1, items: [{ itemId: 'q', revision: 1, body: { kind: 'question', question: '', options: [], resolution: { state: 'pending' },
      questions: [{ id: 'a', question: 'Pick some', multiSelect: true, options: [{ id: '1', label: 'One' }] }] } }] } }
    expect(pendingPrompt(history)).toMatchObject({ readOnly: true, options: [], text: 'Pick some' })
  })
})
