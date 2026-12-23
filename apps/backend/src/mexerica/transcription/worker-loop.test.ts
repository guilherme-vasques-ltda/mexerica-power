// Modified by Guilherme Vasques Ltda for Mexerica. See NOTICE.
import { expect, test } from 'bun:test'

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

test('while one owner’s file is on its way, only other owners are asked for', async () => {
  const skipped: (readonly string[])[] = []
  const stop = worker(async (options) => {
    skipped.push(options.skipOwners)

    return skipped.length === 1 ? { ownerId: 'slow' } : null
  })

  try {
    for (let tries = 0; skipped.length < 2 && tries < 100; tries++) await Bun.sleep(40)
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
    await Bun.sleep(4_500)
  } finally {
    stop()
  }
  expect(asked).toBe(1)
}, 15_000)

test('a database that never answers is asked again, so the queue does not stop for good', async () => {
  const asked: number[] = []
  const stop = worker(() => {
    asked.push(Date.now())

    return never
  }, 50)

  try {
    for (let tries = 0; asked.length < 2 && tries < 200; tries++) await Bun.sleep(40)
  } finally {
    stop()
  }
  expect(asked.length).toBeGreaterThan(1)
}, 15_000)
