import { expect, test } from 'bun:test'

import { parseCloudWorkStatus } from './cloud-work'

test('accepts only confirmed boolean availability and a usable balance', () => {
  const valid = { availability: { available: true, hoursLeft: 0.75 }, work: [] }

  expect(parseCloudWorkStatus(valid)).toEqual(valid)
  for (const availability of [
    { available: 'false', hoursLeft: 1 },
    { available: true, hoursLeft: '1' },
    { available: false, reason: 'account_error', hoursLeft: 0 },
    { available: true, hoursLeft: -1 },
  ])
    expect(() => parseCloudWorkStatus({ availability, work: [] })).toThrow()
})
