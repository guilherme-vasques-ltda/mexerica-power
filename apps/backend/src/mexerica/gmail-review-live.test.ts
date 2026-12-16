import { describe, expect, test } from 'bun:test'

import { reviewEnabledWith } from './gmail-review-live'

describe('Gmail review switch', () => {
  const sealer = (available: boolean) => ({ available: () => available })

  test('on only with the flag and a key to seal the message with', () => {
    expect(reviewEnabledWith(false, sealer(true))).toBe(false)
    expect(reviewEnabledWith(true, sealer(false))).toBe(false)
    expect(reviewEnabledWith(true, sealer(true))).toBe(true)
  })
})
