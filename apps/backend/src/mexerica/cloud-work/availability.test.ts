import { expect, test } from 'bun:test'

import { cloudAvailability } from './availability'

test('stops checking immediately when cloud computers are switched off', async () => {
  const unexpected = () => {
    throw new Error('The check should stop when cloud computers are switched off')
  }
  const availability = await cloudAvailability(
    { teamId: 'team', userId: 'person' },
    {
      limits: () => Promise.resolve(null),
      now: () => new Date('2026-01-01T00:00:00Z'),
      isMember: unexpected,
      hasAi: unexpected,
    },
  )

  expect(availability).toEqual({ available: false, reason: 'off', hoursLeft: 0 })
})
