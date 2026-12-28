import { expect, test } from 'bun:test'

import { retentionCutoff } from './retention'

test('support retention uses calendar months and clamps the date at the end of a short month', () => {
  expect(retentionCutoff(new Date('2028-03-31T10:00:00Z'), 1).toISOString()).toBe(
    '2028-02-29T10:00:00.000Z',
  )
  expect(retentionCutoff(new Date('2027-12-28T10:00:00Z'), 12).toISOString()).toBe(
    '2026-12-28T10:00:00.000Z',
  )
})
