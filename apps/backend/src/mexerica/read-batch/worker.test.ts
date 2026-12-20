import { expect, test } from 'bun:test'

import { aggregateReadCounts } from './worker'

const binary = process.env.MEXERICA_READ_BATCH_TEST_BINARY

test.skipIf(!binary)('runs the Rust child and returns only a final aggregate', async () => {
  const called: number[] = []
  const result = await aggregateReadCounts(binary!, 15, AbortSignal.timeout(5000), async (i) => {
    called.push(i)

    return i + 1
  })

  expect(result).toBe(120)
  expect(called).toEqual(Array.from({ length: 15 }, (_, i) => i))
})

test.skipIf(!binary)('stops all following reads on refusal or cancellation', async () => {
  for (const abort of [false, true]) {
    const controller = new AbortController()
    const called: number[] = []
    const batch = aggregateReadCounts(
      binary!,
      5,
      AbortSignal.any([controller.signal, AbortSignal.timeout(5000)]),
      async (i) => {
        called.push(i)
        if (i === 1 && abort) controller.abort()

        return i === 1 && !abort ? undefined : 12
      },
    )

    await expect(batch).rejects.toThrow()
    expect(called).toEqual([0, 1])
  }
})
