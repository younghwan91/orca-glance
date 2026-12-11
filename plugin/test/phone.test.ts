import { describe, it, expect } from 'vitest'
import { parseSettings } from '../src/phone'

describe('parseSettings', () => {
  it('reads stored JSON', () => expect(parseSettings('{"origin":"https://h","token":"t"}')).toEqual({ origin: 'https://h', token: 't' }))
  it('falls back to empty on garbage or null', () => {
    expect(parseSettings('{oops')).toEqual({ origin: '', token: '' })
    expect(parseSettings(null)).toEqual({ origin: '', token: '' })
  })
})
