import { describe, it, expect } from 'vitest'
import { truncate, wrap, width } from '../src/text'

describe('truncate', () => {
  it('leaves short text alone', () => expect(truncate('abc', 5)).toBe('abc'))
  it('cuts by code points and adds an ellipsis', () => expect(truncate('abcdef', 4)).toBe('abc…'))
  it('counts Hangul and emoji as two cells', () => {
    expect(width('a가😀')).toBe(5)
    expect(truncate('가나다라', 5)).toBe('가나…')
  })
  it('truncate keeps surrogate pairs', () => {
    const s = '가나😀다라마'
    const t = truncate(s, 7)
    expect(t).toBe('가나😀…')
    expect([...t].every(c => !/[\uD800-\uDFFF]/.test(c) || c.length === 2)).toBe(true)
  })
})

describe('wrap', () => {
  it('splits on width, keeping newlines', () => {
    expect(wrap('abcdefgh\nij', 3)).toEqual(['abc', 'def', 'gh', 'ij'])
  })
  it('wraps Hangul by cell width', () => {
    expect(wrap('가나다라', 4)).toEqual(['가나', '다라'])
  })
  it('prefers breaking at spaces', () => {
    expect(wrap('aa bb cc', 5)).toEqual(['aa bb', 'cc'])
  })
  it('keeps leading spaces, drops spaces at a break, and always advances', () => {
    expect(wrap('  ab', 10)).toEqual(['  ab'])
    expect(wrap('ab   cd', 3)).toEqual(['ab', 'cd'])
    expect(wrap('ab ', 2)).toEqual(['ab'])
    expect(wrap('가나', 1)).toEqual(['가', '나'])
  })
  it('stays fast on long one-line text', () => {
    const t = performance.now()
    expect(wrap('가'.repeat(100_000), 58)).toHaveLength(Math.ceil(100_000 / 29))
    expect(performance.now() - t).toBeLessThan(1000) // about 10 ms; it took 7 s when quadratic
  })
})

describe('fitBytes', () => {
  it('leaves short text alone and trims long text to the byte budget at a line edge', async () => {
    const { fitBytes, MAX_BYTES } = await import('../src/text')
    expect(fitBytes('짧음\n둘')).toBe('짧음\n둘')
    const big = Array.from({ length: 12 }, () => '가'.repeat(30)).join('\n')
    const out = fitBytes(big)
    expect(new TextEncoder().encode(out).length).toBeLessThanOrEqual(MAX_BYTES)
    expect(out.split('\n').slice(0, -1).every(l => l === '가'.repeat(30))).toBe(true)
  })
})
