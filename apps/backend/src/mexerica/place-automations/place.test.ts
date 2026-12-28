import { describe, expect, test } from 'bun:test'

import { triggerScheduleDescription } from '@/lib/agent/trigger-service/schedule-description'
import { scheduledFireStamp } from '@/lib/agent/trigger-run-anomalies'
import { AppError } from '@/lib/errors'

import { parsePlaceStart, placeOfNewTrigger } from './place'

const code = (work: () => unknown) => {
  try {
    work()
  } catch (error) {
    return (error as AppError).code
  }
}
const person = { userId: 'person', teamId: 'team' }
const place = { triggerType: 'place', place: { event: 'arrive' } }

describe('automations by place', () => {
  test('takes an arrival or a departure and nothing else', () => {
    expect(parsePlaceStart({ event: 'arrive' })).toEqual({ event: 'arrive' })
    expect(parsePlaceStart({ event: 'leave' })).toEqual({ event: 'leave' })
    for (const value of [undefined, null, [], 'arrive', {}, { event: 'near' }])
      expect(code(() => parsePlaceStart(value))).toBe('invalid_place')
    expect(code(() => parsePlaceStart({ event: 'arrive', name: 'Home' }))).toBe('invalid_place')
  })

  test('switched off, none is created', () => {
    expect(placeOfNewTrigger(place, person, true)).toEqual({ event: 'arrive' })
    expect(code(() => placeOfNewTrigger(place, person, false))).toBe('place_automations_off')
  })

  test('other types take no place, switched on or off', () => {
    expect(placeOfNewTrigger({ triggerType: 'cron' }, person, false)).toBeUndefined()
    expect(code(() => placeOfNewTrigger({ ...place, triggerType: 'cron' }, person, true))).toBe(
      'invalid_place',
    )
  })

  test('says how it starts, and runs under the limits of a schedule, with no slot', () => {
    expect(triggerScheduleDescription({ triggerType: 'place', place: { event: 'leave' } })).toBe(
      'When you leave a place',
    )
    expect(scheduledFireStamp({ id: 'a', kind: 'place' })).toEqual({ scheduledTriggerId: 'a' })
    expect(scheduledFireStamp({ id: 'a', kind: 'webhook' })).toEqual({})
  })
})
