// Text fitting for the glasses font: Hangul, CJK, the geometric symbols we use
// as icons and emoji take about two Latin cells (measured in the simulator).

const isWide = (cp: number) =>
  (cp >= 0x1100 && cp <= 0x115f) ||
  cp === 0x00b6 || cp === 0x203b || // ¶ ※
  (cp >= 0x2190 && cp <= 0x21ff) || // arrows
  (cp >= 0x2460 && cp <= 0x24ff) || // ① ⑴
  (cp >= 0x25a0 && cp <= 0x26ff) || // ▲ ● ★ ♥ …
  (cp >= 0x2e80 && cp <= 0xa4cf) ||
  (cp >= 0xac00 && cp <= 0xd7a3) ||
  (cp >= 0xf900 && cp <= 0xfaff) ||
  (cp >= 0xfe30 && cp <= 0xfe4f) ||
  (cp >= 0xff00 && cp <= 0xff60) ||
  (cp >= 0xffe0 && cp <= 0xffe6) ||
  (cp >= 0x1f300 && cp <= 0x1faff) ||
  (cp >= 0x20000 && cp <= 0x3fffd)

const cellsOf = (ch: string) => (isWide(ch.codePointAt(0) ?? 0) ? 2 : 1)

/** Display width in Latin cells. */
export function width(s: string): number {
  let w = 0
  for (const ch of s) w += cellsOf(ch)
  return w
}

/** Cuts to `max` cells (never splitting a surrogate pair), ending with … when cut. */
export function truncate(s: string, max: number): string {
  if (width(s) <= max) return s
  let out = ''
  let w = 0
  for (const ch of s) {
    const c = cellsOf(ch)
    if (w + c > max - 1) break
    out += ch
    w += c
  }
  return out + '…'
}

/** Wraps text to `cols` cells per line, breaking at spaces when it can. */
export function wrap(s: string, cols: number): string[] {
  const out: string[] = []
  for (const para of s.split('\n')) {
    const chars = [...para]
    if (chars.length === 0) { out.push(''); continue }
    // Walks by index: re-measuring the remainder per line froze the glasses on long one-line text.
    let start = 0
    while (start < chars.length) {
      let end = start // end of the longest prefix that fits
      let w = 0
      while (end < chars.length && w + cellsOf(chars[end]) <= cols) w += cellsOf(chars[end++])
      if (end === chars.length) { out.push(chars.slice(start).join('')); break }
      let cut = end
      while (cut > start && chars[cut] !== ' ') cut--
      if (cut === start) cut = Math.max(start + 1, end)
      out.push(chars.slice(start, cut).join('').trimEnd())
      start = cut
      while (chars[start] === ' ') start++
    }
  }
  return out
}

/** textContainerUpgrade rejects content over about 1000 UTF-8 bytes (simulator, SDK 0.0.16). */
export const MAX_BYTES = 990
const enc = new TextEncoder()

/** Drops whole trailing lines (then cuts the last one) until `s` fits in MAX_BYTES. */
export function fitBytes(s: string, max = MAX_BYTES): string {
  if (enc.encode(s).length <= max) return s
  const lines = s.split('\n')
  while (lines.length > 1 && enc.encode(lines.join('\n')).length > max) lines.pop()
  let last = lines.pop() ?? ''
  const head = lines.length ? lines.join('\n') + '\n' : ''
  while (last && enc.encode(head + last + '…').length > max) last = [...last].slice(0, -1).join('')
  return head + last + (enc.encode(head + last).length < enc.encode(s).length ? '…' : '')
}

/** How many lines from `offset` fit in `maxLines` lines and `maxBytes` UTF-8 bytes (at least one). */
export function linesThatFit(lines: string[], offset: number, maxLines: number, maxBytes: number): number {
  let n = 0
  let bytes = 0
  while (n < maxLines && offset + n < lines.length) {
    bytes += enc.encode(lines[offset + n]).length + 1
    if (n > 0 && bytes > maxBytes) break
    n++
  }
  return n
}

/** Non-ASCII glyphs the glasses font draws (checked in the simulator). App copy uses only these. */
export const RENDERABLE = new Set([...'•·…—–▲△▼▽▶◀◆◇■□●○◎★☆→←↑↓①②③④⑤⑥⑦⑧⑨⑴⑵※§¶†‡°±×÷♪♥♣♠│─┌┐└┘├┤┬┴┼█░▒▓'])

/** Emoji and pictographs the glasses font cannot draw, and control or invisible characters. */
function undrawable(ch: string): boolean {
  const cp = ch.codePointAt(0) ?? 0
  if (ch === '\n' || RENDERABLE.has(ch)) return false
  return cp >= 0x1f000 || (cp >= 0x2300 && cp <= 0x23ff) || (cp >= 0x2600 && cp <= 0x27bf) || cp === 0xfe0f || /[\p{Cc}\p{Cf}]/u.test(ch)
}

const tidy = (s: string) => s.replace(/ {2,}/g, ' ').trim()

/** Removes what the glasses font cannot draw (it shows as boxes or blanks). For titles and messages. */
export const clean = (s: string) => tidy([...s.replace(/\t/g, ' ')].filter(ch => !undrawable(ch)).join(''))

/**
 * Like clean, but each removed run shows as □. For prompts and answers: the user approves what
 * they read, so `install🙂.sh` must not look like `install.sh`.
 */
export function cleanMarked(s: string): string {
  let out = ''
  let hidden = false
  for (const ch of s.replace(/\t/g, ' ')) {
    const h = undrawable(ch)
    if (!h) out += ch
    else if (!hidden) out += '□'
    hidden = h
  }
  return tidy(out)
}
