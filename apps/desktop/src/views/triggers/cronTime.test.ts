import assert from 'node:assert/strict'
import test from 'node:test'

import { utcTimeOfDayInZone, zoneLabel } from './cronTime.ts'

const at = (iso: string) => new Date(iso)

test('utcTimeOfDayInZone reports the day shift and follows DST', () => {
  const summer = at('2026-07-01T12:00:00Z')
  const winter = at('2026-12-01T12:00:00Z')

  assert.deepEqual(utcTimeOfDayInZone(1, 0, 'America/Los_Angeles', summer), {
    hm: '18:00',
    dayShift: -1,
  })
  assert.deepEqual(utcTimeOfDayInZone(1, 0, 'America/Los_Angeles', winter), {
    hm: '17:00',
    dayShift: -1,
  })
  assert.deepEqual(utcTimeOfDayInZone(20, 0, 'Asia/Taipei', summer), { hm: '04:00', dayShift: 1 })
  assert.deepEqual(utcTimeOfDayInZone(9, 0, 'Asia/Taipei', summer), { hm: '17:00', dayShift: 0 })
})

test('zoneLabel names the place, not its id, and the offset in effect there', () => {
  assert.equal(zoneLabel('Asia/Taipei', at('2026-09-21T00:00:00Z')), 'Taipei, UTC+8')
  assert.equal(zoneLabel('Asia/Kolkata', at('2026-09-21T00:00:00Z')), 'Kolkata, UTC+5:30')
  assert.equal(zoneLabel('America/New_York', at('2026-01-21T00:00:00Z')), 'New York, UTC-5')
  assert.equal(zoneLabel('America/New_York', at('2026-09-21T00:00:00Z')), 'New York, UTC-4')
  assert.equal(
    zoneLabel('America/Argentina/Buenos_Aires', at('2026-09-21T00:00:00Z')),
    'Buenos Aires, UTC-3',
  )
  assert.equal(zoneLabel('UTC', at('2026-09-21T00:00:00Z')), 'UTC')
})
