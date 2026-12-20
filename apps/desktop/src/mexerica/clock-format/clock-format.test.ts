import assert from 'node:assert/strict'
import test from 'node:test'

import {
  formatClock,
  isClockFormat,
  systemHourCycle,
} from '../../../shared/mexerica/clock-format.ts'
import { returnTime, snoozeTimes } from '../../views/inbox/snooze.ts'
import {
  datetimeLocalValue,
  parseSnoozeLocalTime,
  SNOOZE_MINUTES,
  snoozeHourOptions,
} from '../conversation-lifecycle/snooze.ts'

const midnight = '2026-12-20T00:00:00.000Z'
const noon = '2026-12-20T12:00:00.000Z'
const utc = { timeZone: 'UTC' }

test('System follows the device hour cycle independently of the app language', () => {
  assert.equal(systemHourCycle('en-US'), 'h12')
  assert.equal(systemHourCycle('pt-BR'), 'h23')
  assert.equal(formatClock(noon, 'en', { format: 'system', system: 'h23' }, utc), '12:00')
  assert.match(formatClock(noon, 'ja', { format: 'system', system: 'h12' }, utc), /午後.*12:00/u)
})

test('explicit clock formats handle midnight and noon and preserve the timestamp', () => {
  const twelve = { format: '12h', system: 'h23' } as const
  const twentyFour = { format: '24h', system: 'h12' } as const

  assert.match(formatClock(midnight, 'en', twelve, utc), /^12:00\sAM$/)
  assert.match(formatClock(noon, 'en', twelve, utc), /^12:00\sPM$/)
  assert.equal(formatClock(midnight, 'en', twentyFour, utc), '00:00')
  assert.equal(formatClock(noon, 'en', twentyFour, utc), '12:00')

  const preserved = new Date(midnight)

  assert.equal(formatClock(preserved, 'en', twentyFour, { timeZone: 'America/Sao_Paulo' }), '21:00')
  assert.equal(preserved.toISOString(), midnight)
})

test('unsupported settings and invalid times are not displayed or written as a choice', () => {
  for (const value of [undefined, null, 'h24', '', 24, { format: '12h' }]) {
    assert.equal(isClockFormat(value), false)
  }
  assert.equal(isClockFormat('system'), true)
  assert.equal(formatClock('invalid', 'en', { format: 'system', system: 'h12' }), '')
  assert.equal(returnTime('invalid'), '')
})

test('snooze labels change but preset instants and the local input value do not', () => {
  const now = new Date(2026, 11, 20, 14, 30)
  const twelve = snoozeTimes(now, '12h')
  const twentyFour = snoozeTimes(now, '24h')

  assert.deepEqual(
    twelve.map(({ until }) => until.toISOString()),
    twentyFour.map(({ until }) => until.toISOString()),
  )
  assert.match(twelve[1].label, /9:00\sAM$/)
  assert.match(twentyFour[1].label, /09:00$/)
  assert.equal(datetimeLocalValue(twelve[1].until), '2026-12-21T09:00')
  assert.deepEqual(parseSnoozeLocalTime('2026-12-21T09:00'), twelve[1].until)
})

test('nonexistent or malformed local input cannot silently select a different time', () => {
  process.env.TZ = 'America/New_York'
  assert.equal(parseSnoozeLocalTime('2026-03-08T02:30'), null)
  assert.equal(parseSnoozeLocalTime('2026-02-31T09:00'), null)
  assert.equal(parseSnoozeLocalTime('2026-03-08T24:00'), null)
  assert.equal(parseSnoozeLocalTime('2026-03-08T12:00Z'), null)
  assert.equal(parseSnoozeLocalTime('2026-03-08T03:30')?.toISOString(), '2026-03-08T07:30:00.000Z')
})

test('a snooze picker can change its labels without changing the chosen hour or minute', () => {
  const twelve = snoozeHourOptions('12h')
  const twentyFour = snoozeHourOptions('24h')

  assert.deepEqual(
    twelve.map((choice) => choice.value),
    twentyFour.map((choice) => choice.value),
  )
  assert.equal(twelve.length, 24)
  assert.match(twelve[0].label, /^12\sAM$/)
  assert.match(twelve[12].label, /^12\sPM$/)
  assert.match(twelve[14].label, /^2\sPM$/)
  assert.equal(twentyFour[0].label, '00')
  assert.equal(twentyFour[14].label, '14')
  assert.equal(SNOOZE_MINUTES.length, 60)
  assert.equal(SNOOZE_MINUTES[37].value, '37')
  assert.equal(
    parseSnoozeLocalTime(
      `2026-03-08T${twelve[14].value}:${SNOOZE_MINUTES[37].value}`,
    )?.getMinutes(),
    37,
  )
})
