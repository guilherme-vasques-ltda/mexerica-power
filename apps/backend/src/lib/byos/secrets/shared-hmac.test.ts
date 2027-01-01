import { afterEach, describe, expect, test } from 'bun:test'

import { createSealer } from './shared'

const oldKey = 'aa'.repeat(32)
const newKey = 'bb'.repeat(32)
const sealer = createSealer({
  subject: 'machine address',
  keyEnvs: ['TEST_HMAC_KEY'],
  keyId: () => 'test',
  recovery: 'Re-enroll.',
})

afterEach(() => {
  delete process.env.TEST_HMAC_KEY
  delete process.env.TEST_HMAC_KEY_PREVIOUS
})

describe('sealer HMACs', () => {
  test('returns current and previous domain-separated HMACs during rotation', () => {
    process.env.TEST_HMAC_KEY = oldKey
    const old = sealer.hmacs('egress', '203.0.113.10')[0]

    process.env.TEST_HMAC_KEY = newKey
    process.env.TEST_HMAC_KEY_PREVIOUS = oldKey

    const rotated = sealer.hmacs('egress', '203.0.113.10')

    expect(rotated).toHaveLength(2)
    expect(rotated[0]).not.toBe(old)
    expect(rotated[1]).toBe(old)
    expect(sealer.hmacs('egress', '203.0.113.10')).toEqual(rotated)
    expect(sealer.hmacs('other-purpose', '203.0.113.10')).not.toContain(old)
    expect(sealer.hmacs('egress', '203.0.113.11')).not.toContain(old)
  })

  test('refuses an empty domain', () => {
    process.env.TEST_HMAC_KEY = oldKey

    expect(() => sealer.hmacs('', 'value')).toThrow('HMAC domain is required')
  })
})
