/** Cuts to `max` code points (never splitting a surrogate pair), ending with … when cut. */
export function truncate(s: string, max: number): string {
  const cps = [...s]
  return cps.length <= max ? s : cps.slice(0, Math.max(0, max - 1)).join('') + '…'
}

/** Wraps text to `cols` code points per line, breaking at spaces when it can. */
export function wrap(s: string, cols: number): string[] {
  const out: string[] = []
  for (const para of s.split('\n')) {
    let rest = [...para]
    if (rest.length === 0) { out.push(''); continue }
    while (rest.length > cols) {
      let cut = rest.lastIndexOf(' ', cols)
      if (cut <= 0) cut = cols
      out.push(rest.slice(0, cut).join('').trimEnd())
      rest = rest.slice(cut)
      while (rest[0] === ' ') rest.shift()
    }
    if (rest.length) out.push(rest.join(''))
  }
  return out
}
