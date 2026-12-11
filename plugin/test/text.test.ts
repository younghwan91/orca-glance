import { describe, it, expect } from 'vitest'
import { truncate, wrap } from '../src/text'

describe('truncate', () => {
  it('leaves short text alone', () => expect(truncate('abc', 5)).toBe('abc'))
  it('cuts by code points and adds an ellipsis', () => expect(truncate('abcdef', 4)).toBe('abc…'))
  it('truncate keeps surrogate pairs', () => {
    const s = '가나😀다라마'
    const t = truncate(s, 4)
    expect(t).toBe('가나😀…')
    expect([...t].every(c => !/[\uD800-\uDFFF]/.test(c) || c.length === 2)).toBe(true)
  })
})

describe('wrap', () => {
  it('splits on width, keeping newlines', () => {
    expect(wrap('abcdefgh\nij', 3)).toEqual(['abc', 'def', 'gh', 'ij'])
  })
  it('prefers breaking at spaces', () => {
    expect(wrap('aa bb cc', 5)).toEqual(['aa bb', 'cc'])
  })
})
