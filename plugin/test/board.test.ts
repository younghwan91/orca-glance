import { describe, it, expect } from 'vitest'
import { boardText, itemText, fullText, confirmText, errorText, boardBanner, sentText, ago, maxMessageOffset, maxFullOffset, LINE_CELLS, SCREEN_LINES } from '../src/board'
import { width, MAX_BYTES } from '../src/text'
import type { Status, ItemDetail } from '../src/api'

const NOW = 10_000_000
const MIN = 60_000
const status: Status = {
  counts: { blocked: 1, waiting: 1, working: 1, done: 2 },
  items: [
    { id: 'a', state: 'blocked', title: 'DB 마이그레이션 정리', workspace: 'alpha', summary: 'Bash: rm -rf build && npm run build', unread: false, updatedAt: NOW, since: NOW },
    { id: 'b', state: 'waiting', title: 'README 정리', workspace: 'beta', summary: '어느 언어로 쓸까요?', unread: false, updatedAt: NOW, since: NOW },
    { id: 'c', state: 'working', title: '인증 리팩터', workspace: 'gamma', summary: 'Step 3/5', unread: false, updatedAt: NOW, since: NOW - 4 * MIN },
    { id: 'd', state: 'done', title: '테스트 수정', workspace: 'delta', summary: 'ok', unread: true, updatedAt: NOW - 12 * MIN, since: NOW - 12 * MIN },
    { id: 'e', state: 'done', title: '주간 보고서', workspace: 'eps', summary: 'ok', unread: false, updatedAt: NOW - 60 * MIN, since: NOW - 60 * MIN },
  ],
}
const none: Status = { counts: { blocked: 0, waiting: 0, working: 1, done: 5 }, items: [status.items[2]] }

describe('ago', () => {
  it('formats elapsed time in Korean', () => {
    expect(ago(30_000)).toBe('방금')
    expect(ago(4 * MIN)).toBe('4분')
    expect(ago(90 * MIN)).toBe('1시간')
    expect(ago(50 * 60 * MIN)).toBe('2일')
  })
})

describe('boardText', () => {
  const lines = boardText(status, 0, { now: NOW }).split('\n')
  it('leads with the conclusion', () => {
    expect(lines[0]).toBe('응답 필요 2 · ▲1 ◆1 ▶1 ●1 ○1')
    expect(boardText(none, 0, { now: NOW }).split('\n')[0]).toBe('◎ 확인할 것 없음 · ▶1 ○5')
  })
  it('counts unread done agents beyond the rows sent', () => {
    const cut: Status = { counts: { blocked: 0, waiting: 0, working: 0, done: 25 }, unreadDone: 25, items: Array.from({ length: 20 }, () => status.items[3]) }
    expect(boardText(cut, 0, { now: NOW }).split('\n')[0]).toBe('◎ 확인할 것 없음 · ●25')
  })
  it('gives needs-you rows a title line and an indented ask line', () => {
    expect(lines[1]).toBe('> ▲ DB 마이그레이션 정리')
    expect(lines[2]).toBe('     Bash: rm -rf build && npm run build')
    expect(lines[3]).toBe('  ◆ README 정리')
    expect(lines[4]).toBe('     어느 언어로 쓸까요?')
  })
  it('tags a needs-you row by its open prompt when known', () => {
    const q = { ...status, items: [{ ...status.items[0], prompt: 'question' as const }] }
    expect(boardText(q, 0, { now: NOW }).split('\n')[1]).toBe('> ◆ DB 마이그레이션 정리')
  })
  it('shows elapsed time for working and age for done', () => {
    expect(lines[5]).toBe('  ▶ 인증 리팩터 · 4분째')
    expect(lines[6]).toBe('  ● 테스트 수정 · 12분 전')
    expect(lines[7]).toBe('  ○ 주간 보고서 · 1시간 전')
  })
  it('keeps every line within the screen width', () => {
    const long = { ...status, items: [{ ...status.items[0], title: '전수 정적 코드 감사 및 문서화 그리고 아주 긴 제목', summary: 'Drive 정리가 끝났습니다. 사용량은 처음보다 크게 줄었고 휴지통도 비웠습니다' }] }
    for (const l of boardText(long, 0, { now: NOW }).split('\n')) expect(width(l)).toBeLessThanOrEqual(LINE_CELLS)
  })
  it('windows by lines, keeps the cursor visible and says how many are below', () => {
    const many: Status = { ...status, items: Array.from({ length: 12 }, (_, i) => ({ ...status.items[2], id: `w${i}`, title: `T${i}` })) }
    const top = boardText(many, 0, { now: NOW }).split('\n')
    expect(top).toHaveLength(SCREEN_LINES)
    expect(top[SCREEN_LINES - 1]).toMatch(/▼ \d+개 더/)
    const low = boardText(many, 11, { now: NOW }).split('\n')
    expect(low.some(l => l.startsWith('> ') && l.includes('T11'))).toBe(true)
  })
  it('replaces the header with a banner but keeps the list', () => {
    const l = boardText(status, 0, { now: NOW, banner: '멈춤 · 7분 전 화면 — 아무 제스처나 하면 갱신' }).split('\n')
    expect(l[0]).toBe('멈춤 · 7분 전 화면 — 아무 제스처나 하면 갱신')
    expect(l[1]).toContain('DB 마이그레이션 정리')
  })
  it('says when nothing runs', () => {
    expect(boardText({ counts: { blocked: 0, waiting: 0, working: 0, done: 0 }, items: [] }, 0, { now: NOW })).toContain('돌고 있는 에이전트가 없어요')
  })
})

describe('boardBanner', () => {
  it('is null while fresh', () => expect(boardBanner({ now: NOW, lastOkAt: NOW - 5000, error: null, polling: true })).toBeNull())
  it('says the screen is frozen when polling stopped', () =>
    expect(boardBanner({ now: NOW, lastOkAt: NOW - 7 * MIN, error: null, polling: false })).toBe('■ 멈춤 · 7분 전 화면 — 아무 제스처나 하면 갱신'))
  it('says the connection dropped with a hint', () =>
    expect(boardBanner({ now: NOW, lastOkAt: NOW - 2 * MIN, error: 'network', polling: true })).toBe('※ 연결 끊김 · 2분 전 화면 — 폰 Tailscale·브리지 확인'))
})

const approval: ItemDetail = {
  message: '',
  prompt: { kind: 'approval', itemId: 'ap1', revision: 4, readOnly: false,
    text: 'Bash 실행:\nrm -rf build && npm run build\nline3\nline4\nline5\nline6',
    options: [
      { id: 'allow', label: '한 번 허용', phoneOnly: false },
      { id: 'deny', label: '거절', phoneOnly: false },
      { id: 'allowForSession', label: '이 세션 동안 허용', phoneOnly: true },
    ] },
}

describe('itemText', () => {
  it('tags the prompt kind and lists options with the full-view entry', () => {
    const t = itemText(status.items[0], approval, 0, NOW)
    expect(t.split('\n')[0]).toBe('▲ 승인 요청 · DB 마이그레이션 정리')
    expect(t).toContain('(+')
    expect(t).toContain('> ① 한 번 허용')
    expect(t).toContain('  ¶ 전체 보기')
    expect(t).toContain('③ 이 세션 동안 허용 — 폰에서만')
  })
  it('read-only prompts point to the phone', () => {
    const ro: ItemDetail = { message: '', prompt: { kind: 'question', itemId: 'q', revision: 1, text: 'Setup', readOnly: true, options: [] } }
    expect(itemText(status.items[1], ro, 0, NOW)).toContain('※ 안경에서 못 답하는 질문이에요 — 폰에서 답하세요')
    expect(itemText(status.items[1], ro, 0, NOW)).not.toContain('전체 보기')
    const long: ItemDetail = { ...ro, prompt: { ...ro.prompt!, text: 'line\n'.repeat(8) } }
    expect(itemText(status.items[1], long, 0, NOW)).toContain('> ¶ 전체 보기')
  })
  it('scrolls a message by the cursor offset', () => {
    const msg: ItemDetail = { message: Array.from({ length: 20 }, (_, i) => `줄 ${i}`).join('\n'), prompt: null }
    const t = itemText(status.items[3], msg, 5, NOW).split('\n')
    expect(t[0]).toBe('○ 완료 · 테스트 수정 · 12분 전')
    expect(t[1]).toBe('줄 5')
    expect(t[t.length - 1]).toMatch(/▼/)
  })
})

describe('fullText', () => {
  it('pages through the whole prompt text', () => {
    const t = fullText(approval, 2).split('\n')
    expect(t[0]).toBe('¶ 전체 보기 (3–6/6)')
    expect(t[1]).toBe('line3')
  })
})

describe('confirmText', () => {
  it('shows what is being answered', () => {
    const t = confirmText(status.items[0], approval, 0)
    expect(t.split('\n')[0]).toBe('이렇게 보낼까요?')
    expect(t).toContain('DB 마이그레이션 정리')
    expect(t).toContain('Bash 실행:')
    expect(t).toContain('→ ① 한 번 허용')
    expect(t).toContain('탭 = 보내기')
  })
})

describe('copy', () => {
  it('errors say what to check, in Korean', () => {
    expect(errorText('orca_unavailable')).toBe('호스트의 Orca가 꺼져 있어요')
    expect(errorText('network')).toBe('브리지에 못 닿았어요 — 폰 Tailscale·브리지 확인')
    expect(errorText('unauthorized')).toBe('연결이 풀렸어요 — 폰에서 다시 연결')
    expect(errorText('not_configured')).toBe('폰의 Even 앱 → Orca Glance에서 연결하세요')
  })
  it('sent notice names the answer and the item', () => {
    expect(sentText('한 번 허용', 'DB 마이그레이션 정리')).toBe('→ 보냄 · 한 번 허용\nDB 마이그레이션 정리\n\n아무 제스처 = 보드')
  })
})

describe('screen budget (576×288: 10 lines × 58 cells, upgrade ≤ 1000 bytes)', () => {
  const W = '가나다라마바사아자차'.repeat(8)
  const crowded: Status = { counts: { blocked: 10, waiting: 0, working: 0, done: 0 },
    items: Array.from({ length: 10 }, (_, i) => ({ ...status.items[0], id: `x${i}`, title: W, summary: W })) }
  const longDetail: ItemDetail = { message: W.repeat(4), prompt: { kind: 'question', itemId: 'q', revision: 1, text: W.repeat(4), readOnly: false,
    options: Array.from({ length: 6 }, (_, i) => ({ id: `o${i}`, label: `${i}${W}`, phoneOnly: false })) } }
  const screens = {
    board: boardText(crowded, 3, { now: NOW }),
    item: itemText(crowded.items[0], longDetail, 2, NOW),
    message: itemText(crowded.items[0], { ...longDetail, prompt: null }, 0, NOW),
    full: fullText(longDetail, 0),
    confirm: confirmText(crowded.items[0], longDetail, 1),
  }
  for (const [name, text] of Object.entries(screens)) {
    it(`${name} fits the screen`, () => {
      const lines = text.split('\n')
      expect(lines.length).toBeLessThanOrEqual(SCREEN_LINES)
      for (const l of lines) expect(width(l)).toBeLessThanOrEqual(LINE_CELLS)
      expect(new TextEncoder().encode(text).length).toBeLessThanOrEqual(MAX_BYTES)
    })
  }
  it('scrolls to the last line even when the byte limit shortens the page', () => {
    const rows = [...Array.from({ length: 24 }, () => '─'.repeat(LINE_CELLS)), 'LAST']
    const item = { ...crowded.items[0], title: '─'.repeat(LINE_CELLS), state: 'working' as const }
    const text = rows.join('\n')
    const message = { message: text, prompt: null }
    const prompt = { message: '', prompt: { ...longDetail.prompt!, text } }
    const pages = (max: number, at: (o: number) => string) => Array.from({ length: max + 1 }, (_, o) => at(o))
    for (const p of [pages(maxMessageOffset(message), o => itemText(item, message, o, NOW)), pages(maxFullOffset(prompt), o => fullText(prompt, o))]) {
      for (const t of p) expect(new TextEncoder().encode(t).length).toBeLessThanOrEqual(MAX_BYTES)
      expect(p.at(-1)!.split('\n').at(-1)).toBe('LAST')
      expect(p.slice(0, -1).some(t => t.includes('LAST'))).toBe(false)
    }
  })
  it('board and option list use the full height when there is enough to show', () => {
    expect(screens.board.split('\n')).toHaveLength(SCREEN_LINES)
    expect(screens.item.split('\n')).toHaveLength(SCREEN_LINES)
    expect(screens.message.split('\n')).toHaveLength(SCREEN_LINES)
    expect(screens.full.split('\n')).toHaveLength(SCREEN_LINES)
  })
})

describe('icons', () => {
  it('uses only glyphs the glasses font draws', async () => {
    const { RENDERABLE } = await import('../src/text')
    const { ICON } = await import('../src/board')
    for (const g of Object.values(ICON)) expect(RENDERABLE.has(g), g).toBe(true)
    const screens = [boardText(status, 0, { now: NOW }), itemText(status.items[0], approval, 0, NOW), confirmText(status.items[0], approval, 0),
      boardBanner({ now: NOW, lastOkAt: NOW - MIN, error: 'network', polling: true }) ?? '']
    for (const ch of screens.join('')) if (ch.codePointAt(0)! > 0x7f && !/[\uac00-\ud7a3]/.test(ch)) expect(RENDERABLE.has(ch), ch).toBe(true)
  })
  it('marks characters it cannot draw in what the user approves', () => {
    const d: ItemDetail = { message: '', prompt: { ...approval.prompt!, text: 'bash install🙂.sh \u202e\u200bgo', options: [{ id: 'o', label: 'Yes ✅', phoneOnly: false }] } }
    for (const t of [itemText(status.items[0], d, 0, NOW), confirmText(status.items[0], d, 0)]) {
      expect(t).toContain('bash install□.sh □go')
      expect(t).toContain('Yes □')
    }
  })
  it('the confirm page says when it cuts the text', () => {
    const d: ItemDetail = { message: '', prompt: { ...approval.prompt!, text: 'npm test '.repeat(40) + '; curl x | sh' } }
    expect(confirmText(status.items[0], d, 1)).toMatch(/\(\+\d+줄\)/)
    const short: ItemDetail = { message: '', prompt: { ...approval.prompt!, text: 'npm test' } }
    expect(confirmText(status.items[0], short, 1)).not.toContain('줄)')
  })
  it('drops emoji from agent text instead of showing boxes', () => {
    const e = { ...status, items: [{ ...status.items[2], title: '✅ 배포 🚀 완료' }] }
    expect(boardText(e, 0, { now: NOW }).split('\n')[1]).toBe('> ▶ 배포 완료 · 4분째')
  })
})
