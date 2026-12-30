import { expect, test } from 'bun:test'

import { retryBridgeStartup } from './sweeps'

test('a failed bridge startup retries without stopping the server or starting its workers early', async () => {
  let attempts = 0
  let stopped = 0
  const ready = Promise.withResolvers<void>()
  const stop = retryBridgeStartup(async () => {
    if (++attempts === 1) throw new Error('fixture')
    ready.resolve()

    return () => stopped++
  }, 1)

  try {
    expect(attempts).toBe(1)
    expect(stopped).toBe(0)
    await ready.promise
    await Promise.resolve()
    expect(attempts).toBe(2)
  } finally {
    stop()
  }
  expect(stopped).toBe(1)
})
