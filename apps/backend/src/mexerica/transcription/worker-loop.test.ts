// Modified by Guilherme Vasques Ltda for Mexerica. See NOTICE.
import { expect, test } from 'bun:test'

import { startTranscriptionWorker } from './worker-loop'

import type { WorkerDeps } from './worker-deps'

test('while one owner’s file is on its way, only other owners are asked for', async () => {
  const skipped: (readonly string[])[] = []
  const never = new Promise<never>(() => undefined)
  const stop = startTranscriptionWorker({
    settings: () => ({ enabled: true, uploadHosts: ['uploads.example.test'] }),
    keys: () => never,
    numbers: { get: () => never },
    queue: {
      claim: async (_now: Date, _lease: number, options: { skipOwners: readonly string[] }) => {
        skipped.push(options.skipOwners)

        return skipped.length === 1 ? { ownerId: 'slow' } : null
      },
    },
    usage: { releaseStale: async () => 0 },
  } as unknown as WorkerDeps)

  try {
    for (let tries = 0; skipped.length < 2 && tries < 100; tries++) await Bun.sleep(40)
  } finally {
    stop()
  }
  expect(skipped.slice(0, 2)).toEqual([[], ['slow']])
})
