import { describe, it, expect } from 'vitest'
import { OsEventTypeList, OsEventTypeList as T } from '@evenrealities/even_hub_sdk'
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
  it('reports leaving the plugin, even with an exit reason', () => {
    expect(eventOf({ sysEvent: { eventType: T.FOREGROUND_EXIT_EVENT } })).toBe('hidden')
    expect(eventOf({ sysEvent: { eventType: T.SYSTEM_EXIT_EVENT, systemExitReasonCode: 1 } })).toBe('hidden')
  })
  it('never turns an event type it does not know into a click', () => {
    const known = [T.CLICK_EVENT, T.DOUBLE_CLICK_EVENT, T.LONG_PRESS_EVENT, T.SCROLL_TOP_EVENT, T.SCROLL_BOTTOM_EVENT, T.FOREGROUND_ENTER_EVENT, T.FOREGROUND_EXIT_EVENT, T.SYSTEM_EXIT_EVENT]
    for (let t = 0; t < 40; t++) if (!known.includes(t)) expect(eventOf({ sysEvent: { eventType: t } }), String(t)).toBeNull()
  })
  it('ignores empty events', () => expect(eventOf({})).toBeNull())
})
