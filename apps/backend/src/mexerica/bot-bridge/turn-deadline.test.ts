import { expect, test } from 'bun:test'

import { turnMinutes } from './turn-deadline'

const now = new Date('2026-12-19T13:05:00Z') // 10:05 in São Paulo

test('Grok, legacy links and API providers keep the half-hour deadline', () => {
  expect(turnMinutes({}, now)).toBe(30)
  for (const provider of ['grok', 'capy', 'devin'] as const)
    expect(turnMinutes({ provider }, now)).toBe(30)
})

test('Muse has two 15-minute visits and half an hour to reply', () => {
  expect(turnMinutes({ provider: 'muse' }, now)).toBe(60)
})

test('Dots includes two future visits, even across the end of the day', () => {
  const dots = { provider: 'dots' } as const

  // 11:00, 12:00 and time to answer until 12:30.
  expect(turnMinutes(dots, now)).toBe(145)
  // At 16:05 the last visit is at 17:00 and the next is at 09:00 tomorrow.
  expect(turnMinutes(dots, new Date('2026-12-19T19:05:00Z'))).toBe(1045)
  // At 17:00 the Bot might already have gone. Allow until 10:30 tomorrow.
  expect(turnMinutes(dots, new Date('2026-12-19T20:00:00Z'))).toBe(1050)
})

test('custom hours follow the local clock and round up partial minutes', () => {
  const schedule = { from: 21, to: 23, timeZone: 'Australia/Darwin' }
  const sent = new Date('2026-12-19T11:59:10Z') // 21:29:10 locally

  for (const provider of ['dots', 'muse'] as const)
    expect(turnMinutes({ provider, schedule }, sent)).toBe(121)
})

test('a single daily visit can cross a 25-hour day when daylight saving ends', () => {
  const schedule = { from: 9, to: 9, timeZone: 'America/New_York' }
  const sent = new Date('2026-10-31T13:00:00Z') // 09:00 EDT, then two visits at 09:00 EST

  expect(turnMinutes({ provider: 'dots', schedule }, sent)).toBe(49 * 60 + 30)
})
