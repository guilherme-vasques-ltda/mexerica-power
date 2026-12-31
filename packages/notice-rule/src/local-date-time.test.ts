import { expect, test } from 'bun:test'

import { localDateTime, localInstants } from './local-date-time'

test('a missing wall time has no instant and a repeated wall time needs an explicit choice', () => {
  expect(localInstants('2028-03-12T02:30', 'America/New_York')).toEqual([])
  expect(localInstants('2028-11-05T01:30', 'America/New_York')).toEqual([
    '2028-11-05T05:30:00.000Z',
    '2028-11-05T06:30:00.000Z',
  ])
  expect(localInstants('2028-07-05T17:00', 'America/Sao_Paulo')).toEqual([
    '2028-07-05T20:00:00.000Z',
  ])
  expect(localInstants('2028-02-31T17:00', 'America/Sao_Paulo')).toEqual([])
  expect(localDateTime(new Date('2028-07-05T20:00:00.000Z'), 'Asia/Kolkata')).toBe(
    '2028-07-06T01:30',
  )
})
