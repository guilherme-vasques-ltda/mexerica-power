import { expect, test } from 'bun:test'

import { fileSearchTurn } from './file-text'

test('two searches inside files run at once, the rest wait, and a failure frees its place', async () => {
  let running = 0
  let most = 0
  const turns = Array.from({ length: 6 }, (_, index) =>
    fileSearchTurn(async () => {
      running += 1
      most = Math.max(most, running)
      await Bun.sleep(5)
      running -= 1
      if (index % 2) throw new Error('failed')

      return index
    }),
  )
  const settled = await Promise.allSettled(turns)

  expect(most).toBe(2)
  expect(settled.map(({ status }) => status === 'fulfilled')).toEqual([
    true,
    false,
    true,
    false,
    true,
    false,
  ])
  expect(await fileSearchTurn(async () => 'next')).toBe('next')
})
