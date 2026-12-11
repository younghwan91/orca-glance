import { describe, it, expect } from 'vitest'
import { OsEventTypeList } from '@evenrealities/even_hub_sdk'
import { eventOf } from '../src/events'

describe('eventOf', () => {
  it('maps gestures from text and sys events', () => {
    expect(eventOf({ textEvent: { eventType: OsEventTypeList.SCROLL_TOP_EVENT } })).toBe('up')
    expect(eventOf({ sysEvent: { eventType: OsEventTypeList.SCROLL_BOTTOM_EVENT } })).toBe('down')
    expect(eventOf({ sysEvent: { eventType: OsEventTypeList.DOUBLE_CLICK_EVENT } })).toBe('double')
    expect(eventOf({ sysEvent: { eventType: OsEventTypeList.LONG_PRESS_EVENT } })).toBe('long')
    expect(eventOf({ sysEvent: { eventType: OsEventTypeList.FOREGROUND_ENTER_EVENT } })).toBe('foreground')
  })
  it('treats a sys event with no eventType as a click (protobuf default)', () => {
    expect(eventOf({ sysEvent: {} })).toBe('click')
  })
  it('never turns IMU or exit reports into a click', () => {
    expect(eventOf({ sysEvent: { imuData: { x: 1 } } })).toBeNull()
    expect(eventOf({ sysEvent: { systemExitReasonCode: 1 } })).toBeNull()
  })
  it('ignores empty events', () => expect(eventOf({})).toBeNull())
})
