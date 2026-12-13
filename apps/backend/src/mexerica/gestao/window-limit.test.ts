import { expect, test } from 'bun:test'

import { WindowLimit } from './window-limit'

test('counts per key inside the window and starts over after it', () => {
  const limit = new WindowLimit(2, 1000)

  expect([limit.hit('a', 0), limit.hit('a', 10), limit.hit('a', 20)]).toEqual([false, false, true])
  expect(limit.hit('b', 30)).toBe(false)
  expect(limit.hit('a', 1000)).toBe(false)
})

test('windows that are over are dropped, so idle keys do not pile up', () => {
  const limit = new WindowLimit(5, 1000)

  for (let i = 0; i < 100; i++) limit.hit(`key-${String(i)}`, i)
  expect(limit.size).toBe(100)
  limit.hit('late', 5000)
  expect(limit.size).toBe(1)
})
