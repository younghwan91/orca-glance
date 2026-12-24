// Turns Orca's worktree.ps and agentSession.history replies into what the glasses show.
// Both are internal Orca shapes, so every field is read defensively.

import { OrcaError } from './orca-rpc.js'

export type AgentState = 'blocked' | 'waiting' | 'working' | 'done'

export type StatusItem = {
  id: string
  state: AgentState
  title: string
  workspace: string
  summary: string
  unread: boolean
  updatedAt: number
  /** When the agent entered its current state (Orca's stateStartedAt). */
  since: number
  /** For agents waiting on the user: what kind of prompt is open. */
  prompt?: 'approval' | 'question'
}

/** `counts` and `unreadDone` cover every agent; `items` stops at MAX_ROWS. */
export type Status = { counts: Record<AgentState, number>; unreadDone: number; items: StatusItem[] }

export type PromptOption = { id: string; label: string; phoneOnly: boolean }

export type PendingPrompt = {
  kind: 'approval' | 'question'
  itemId: string
  revision: number
  text: string
  options: PromptOption[]
  readOnly: boolean
  /** Set when the question came as a one-entry `questions` list: answer with `answers`, not `optionId`. */
  questionId?: string
}

const PANE_PREFIX = 'structured-agent-session-'
const DAY_MS = 24 * 3_600_000
const MAX_ROWS = 20
const SUMMARY_MAX = 200
const ORDER: AgentState[] = ['blocked', 'waiting', 'working', 'done']

export function sessionIdOf(paneKey: unknown): string | null {
  if (typeof paneKey !== 'string' || !paneKey.startsWith(PANE_PREFIX)) return null
  const rest = paneKey.slice(PANE_PREFIX.length)
  const i = rest.lastIndexOf(':')
  const id = i >= 0 ? rest.slice(0, i) : rest
  return id || null
}

const squash = (s: unknown) => (typeof s === 'string' ? s.replace(/\s+/g, ' ').trim() : '')
const clip = (s: string, n: number) => [...s].slice(0, n).join('')
const basename = (p: unknown) => (typeof p === 'string' ? p.replace(/\/+$/, '').split('/').pop() ?? '' : '')

function preview(input: unknown): string {
  if (input && typeof input === 'object') {
    const o = input as Record<string, unknown>
    for (const k of ['command', 'description', 'file_path', 'path', 'url', 'pattern', 'prompt']) {
      if (typeof o[k] === 'string') return o[k] as string
    }
    return JSON.stringify(input)
  }
  return typeof input === 'string' ? input : ''
}

const seenStates = new Set<string>()
/** Logs each agent state this bridge does not know once: those agents are missing from the board. */
function noteUnknownState(state: unknown) {
  const s = String(state).slice(0, 40)
  if (seenStates.has(s) || seenStates.size >= 20) return
  seenStates.add(s)
  console.warn(`orca: unknown agent state "${s}", agent hidden (Orca updated?)`)
}

export function toStatus(ps: unknown, now: number): Status {
  const worktrees = Array.isArray(ps) ? ps : (ps as any)?.worktrees
  // An empty board would claim nothing needs the user, so an unknown shape is an error.
  if (!Array.isArray(worktrees)) throw new OrcaError('rpc', 'worktree.ps reply has no worktrees list')
  const items: StatusItem[] = []
  for (const w of worktrees) {
    for (const a of w?.agents ?? []) {
      const id = sessionIdOf(a?.paneKey)
      if (!id || a.parentPaneKey) continue
      const state = a.state as AgentState
      if (!ORDER.includes(state)) { noteUnknownState(a.state); continue }
      const updatedAt = Number(a.updatedAt) || 0
      if (state === 'done' && now - updatedAt > DAY_MS) continue
      const summary = a.toolName ? `${a.toolName}: ${squash(preview(a.toolInput))}` : squash(a.lastAssistantMessage)
      items.push({
        id,
        state,
        title: squash(a.conversationName) || squash(a.taskTitle) || squash(a.displayName) || basename(w.path),
        workspace: basename(w.path),
        summary: clip(summary || (state === 'blocked' || state === 'waiting' ? '답을 기다려요' : ''), SUMMARY_MAX),
        unread: Boolean(w.unread),
        updatedAt,
        since: Number(a.stateStartedAt) || updatedAt,
      })
    }
  }
  const counts = { blocked: 0, waiting: 0, working: 0, done: 0 }
  for (const i of items) counts[i.state]++
  const rank = (i: StatusItem) => ORDER.indexOf(i.state) * 2 + (i.state === 'done' && !i.unread ? 1 : 0)
  items.sort((a, b) => rank(a) - rank(b) || b.updatedAt - a.updatedAt)
  const unreadDone = items.filter(i => i.state === 'done' && i.unread).length
  return { counts, unreadDone, items: items.slice(0, MAX_ROWS) }
}

const pageOf = (history: any) => history?.page ?? history ?? {}

/** Approval options the glasses may send: one-time decisions only, by Orca's intent. */
const ONE_TIME_INTENTS = new Set(['allow_once', 'reject_once'])

const optionsOf = (raw: unknown, isApproval: boolean): PromptOption[] =>
  (Array.isArray(raw) ? raw : [])
    .filter(o => o && typeof o.id === 'string')
    .map(o => ({
      id: o.id,
      label: squash(o.label) || o.id,
      phoneOnly: isApproval && !ONE_TIME_INTENTS.has(o.intent),
    }))

/** The newest open prompt, or the open prompt with `itemId` when given. */
export function pendingPrompt(history: unknown, itemId?: string): PendingPrompt | null {
  const page = pageOf(history)
  const items: any[] = Array.isArray(page.items) ? page.items : []
  // When Orca lists the actionable prompts, that list decides; older replies fall back to the item's own state.
  const actionable: string[] | null = Array.isArray(page.actionablePromptIds) ? page.actionablePromptIds : null
  for (let i = items.length - 1; i >= 0; i--) {
    const it = items[i]
    const body = it?.body
    if (body?.kind !== 'approval' && body?.kind !== 'question') continue
    if (itemId !== undefined && it.itemId !== itemId) continue
    const pending = actionable ? actionable.includes(it.itemId) : body.resolution?.state === 'pending'
    if (!pending) continue
    const revision = Number(it.revision)
    if (body.kind === 'approval') {
      const text = [squash(body.title), typeof body.detail === 'string' ? body.detail.trim() : ''].filter(Boolean).join('\n')
      return { kind: 'approval', itemId: it.itemId, revision, text, options: optionsOf(body.options, true), readOnly: false }
    }
    const subs: any[] = Array.isArray(body.questions) ? body.questions : []
    const multi = subs.length > 1 || subs.some(q => q?.multiSelect)
    if (multi) {
      const text = [squash(body.question), ...subs.map(q => squash(q?.question))].filter(Boolean).join('\n')
      return { kind: 'question', itemId: it.itemId, revision, text, options: [], readOnly: true }
    }
    const single = subs[0]
    const text = squash(single?.question) || squash(body.question)
    const options = optionsOf(single?.options ?? body.options, false)
    const p: PendingPrompt = { kind: 'question', itemId: it.itemId, revision, text, options, readOnly: options.length === 0 }
    if (typeof single?.id === 'string') p.questionId = single.id
    return p
  }
  return null
}

export function lastMessage(history: unknown): string {
  const items: any[] = pageOf(history).items ?? []
  for (let i = items.length - 1; i >= 0; i--) {
    const b = items[i]?.body
    if (b?.kind === 'message' && b.role === 'assistant') {
      const text = (b.blocks ?? []).filter((x: any) => x?.type === 'text').map((x: any) => x.text).join('\n').trim()
      if (text) return text
    }
  }
  return ''
}

export function fenceOf(history: unknown): unknown {
  return pageOf(history).fence
}

/** A needs-you row told by its open prompt: its kind, and its text as the summary. */
export function withPrompt(item: StatusItem, p: PendingPrompt | null): StatusItem {
  if (!p) return item
  return { ...item, prompt: p.kind, summary: clip(squash(p.text), SUMMARY_MAX) || item.summary }
}
