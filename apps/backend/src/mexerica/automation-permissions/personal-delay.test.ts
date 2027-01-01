// Modified by Guilherme Vasques Ltda for Mexerica. See NOTICE.
import { expect, test } from 'bun:test'

import { privateDelayExpired } from './personal-delay'

const slot = new Date('2026-12-29T13:00:00Z')

test('the private run may start at the limit, and is ignored a moment later', () => {
  expect(privateDelayExpired(30, slot, new Date('2026-12-29T13:30:00Z'))).toBe(false)
  expect(privateDelayExpired(30, slot, new Date('2026-12-29T13:30:00.001Z'))).toBe(true)
})

test('an existing routine without a limit keeps the latest report', () => {
  expect(privateDelayExpired(undefined, slot, new Date('2026-12-29T15:40:00Z'))).toBe(false)
})
