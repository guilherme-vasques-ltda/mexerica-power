import { expect, test } from 'bun:test'

import { allowLive } from './wiki-search'

test('live reads of published text are limited per person or bot per minute', () => {
  const at = 1_000_000

  for (let i = 0; i < 10; i++) expect(allowLive('team:a', at + i)).toBe(true)
  expect(allowLive('team:a', at + 10)).toBe(false)
  // Someone else is not held back, and a minute later the first one may read again.
  expect(allowLive('team:b', at + 10)).toBe(true)
  expect(allowLive('team:a', at + 60_001)).toBe(true)
})
