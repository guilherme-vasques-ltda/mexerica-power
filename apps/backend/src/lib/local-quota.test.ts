import { afterEach, describe, expect, test } from 'bun:test'

import { consumeLocalPairQuota, resetLocalQuota } from './local-quota'

const ip = (limit: number) => ({ key: 'ip', limit, windowSeconds: 3600 })
const email = (limit: number) => ({ key: 'email', limit, windowSeconds: 86_400 })

afterEach(resetLocalQuota)

describe('consumeLocalPairQuota', () => {
  test('allows up to the limit of either window, then refuses', () => {
    expect(consumeLocalPairQuota(ip(5), email(2), 0)).toBe('allowed')
    expect(consumeLocalPairQuota(ip(5), email(2), 0)).toBe('allowed')
    expect(consumeLocalPairQuota(ip(5), email(2), 0)).toBe('limited')
  })

  test('a refused request spends neither window', () => {
    expect(consumeLocalPairQuota(ip(1), email(5), 0)).toBe('allowed')
    for (let i = 0; i < 10; i++) expect(consumeLocalPairQuota(ip(1), email(5), 0)).toBe('limited')
    // Only one unit of the email window was spent, so it still has four left.
    const other = { key: 'ip2', limit: 5, windowSeconds: 3600 }

    for (let i = 0; i < 4; i++) expect(consumeLocalPairQuota(other, email(5), 0)).toBe('allowed')
    expect(consumeLocalPairQuota(other, email(5), 0)).toBe('limited')
  })

  test('a window opens again after its time has passed', () => {
    expect(consumeLocalPairQuota(ip(1), email(5), 0)).toBe('allowed')
    expect(consumeLocalPairQuota(ip(1), email(5), 3_599_000)).toBe('limited')
    expect(consumeLocalPairQuota(ip(1), email(5), 3_600_000)).toBe('allowed')
  })
})
