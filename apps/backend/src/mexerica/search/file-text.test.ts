import { expect, test } from 'bun:test'

import { fileSearchTurn } from './file-text'

test('file searches wait their turn and receive results after earlier failures', async () => {
  let running = 0
  let most = 0
  const turns = Array.from({ length: 30 }, (_, index) =>
    fileSearchTurn(async () => {
      running += 1
      most = Math.max(most, running)
      await Bun.sleep(1)
      running -= 1
      if (index % 2) throw new Error('failed')

      return index
    }),
  )
  const settled = await Promise.allSettled(turns)

  expect(most).toBe(1)
  expect(settled.map((result) => (result.status === 'fulfilled' ? result.value : null))).toEqual(
    Array.from({ length: 30 }, (_, index) => (index % 2 ? null : index)),
  )
  expect(await fileSearchTurn(async () => 'next')).toBe('next')
})
