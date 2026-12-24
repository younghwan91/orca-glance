import { OsEventTypeList } from '@evenrealities/even_hub_sdk'
import type { Event } from './nav'

/**
 * Maps an Even Hub event to a gesture. A sys/text event without an eventType is a click
 * (protobuf drops the zero value), but IMU and exit reports never are: on the confirm
 * screen a stray click would send an answer.
 */
export function eventOf(ev: any): Event | 'foreground' | 'hidden' | null {
  const e = ev?.textEvent ?? ev?.sysEvent ?? ev?.listEvent
  if (!e || typeof e !== 'object') return null
  if (e.eventType === OsEventTypeList.FOREGROUND_EXIT_EVENT || e.eventType === OsEventTypeList.SYSTEM_EXIT_EVENT) return 'hidden'
  if (e.imuData != null || e.systemExitReasonCode != null) return null
  switch (e.eventType ?? OsEventTypeList.CLICK_EVENT) {
    case OsEventTypeList.CLICK_EVENT: return 'click'
    case OsEventTypeList.DOUBLE_CLICK_EVENT: return 'double'
    case OsEventTypeList.LONG_PRESS_EVENT: return 'long'
    case OsEventTypeList.SCROLL_TOP_EVENT: return 'up'
    case OsEventTypeList.SCROLL_BOTTOM_EVENT: return 'down'
    case OsEventTypeList.FOREGROUND_ENTER_EVENT: return 'foreground'
    default: return null
  }
}
