import { expect, test } from 'bun:test'

import { limitBoxChecks } from './box-check-limit'

test('concurrent requests share only the pending proof for this host installation', async () => {
  const limit = limitBoxChecks()
  const proof = Promise.withResolvers<boolean>()
  let calls = 0
  const attempt = () => {
    calls++

    return proof.promise
  }
  const pending = Array.from({ length: 20 }, () => limit('first', attempt))

  expect(await limit('another', () => Promise.resolve(false))).toBe(false)
  proof.resolve(true)
  expect(await Promise.all(pending)).toEqual(Array<boolean>(20).fill(true))
  expect(calls).toBe(1)
})

test('rejects excess checks instead of caching a successful decision', async () => {
  let now = 1_000
  const limit = limitBoxChecks(() => now)

  for (let i = 0; i < 8; i++) expect(await limit('a', () => Promise.resolve(true))).toBe(true)
  expect(await limit('a', () => Promise.resolve(true))).toBe(false)
  now += 1_001
  expect(await limit('a', () => Promise.resolve(false))).toBe(false)
  expect(await limit('a', () => Promise.resolve(true))).toBe(true)
})
