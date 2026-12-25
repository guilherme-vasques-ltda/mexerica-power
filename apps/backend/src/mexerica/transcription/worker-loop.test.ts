// Modified by Guilherme Vasques Ltda for Mexerica. See NOTICE.
import { afterEach, beforeEach, expect, jest, test } from 'bun:test'

import { startTranscriptionWorker } from './worker-loop'

import type { WorkerDeps } from './worker-deps'

const never = new Promise<never>(() => undefined)
const worker = (
  claim: (options: { skipOwners: readonly string[] }) => Promise<unknown>,
  claimMs?: number,
) =>
  startTranscriptionWorker(
    {
      settings: () => ({ enabled: true, uploadHosts: ['uploads.example.test'] }),
      keys: () => never,
      numbers: { get: () => never },
      queue: {
        claim: (_now: Date, _lease: number, options: { skipOwners: readonly string[] }) =>
          claim(options),
      },
      usage: { releaseStale: async () => 0 },
    } as unknown as WorkerDeps,
    claimMs,
  )

/** Lets this much of the queue's time go by, 10 ms at a time, answering what each moment asked. */
async function pass(ms: number) {
  for (let gone = 0; gone < ms; gone += 10) {
    jest.advanceTimersByTime(10)
    await Promise.resolve()
    await Promise.resolve()
  }
}

beforeEach(() => {
  jest.useFakeTimers()
})
afterEach(() => {
  jest.useRealTimers()
})

test('while one owner’s file is on its way, only other owners are asked for', async () => {
  const skipped: (readonly string[])[] = []
  const stop = worker(async (options) => {
    skipped.push(options.skipOwners)

    return skipped.length === 1 ? { ownerId: 'slow' } : null
  })

  try {
    await pass(4_500)
  } finally {
    stop()
  }
  expect(skipped.slice(0, 2)).toEqual([[], ['slow']])
})

test('a slow database is asked once at a time, so one owner never takes both places', async () => {
  let asked = 0
  const stop = worker(() => {
    asked++

    return never
  })

  try {
    // Two rounds come due while the first answer is still awaited.
    await pass(4_500)
  } finally {
    stop()
  }
  expect(asked).toBe(1)
})

test('a database that never answers is asked again, so the queue does not stop for good', async () => {
  const asked: number[] = []
  const stop = worker(() => {
    asked.push(Date.now())

    return never
  }, 50)

  try {
    await pass(4_500)
  } finally {
    stop()
  }
  expect(asked.length).toBeGreaterThan(1)
})
