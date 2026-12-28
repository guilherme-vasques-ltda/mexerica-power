// Mexerica (MEP-1574, slice 7): a read that cannot go on; it always ends the check as a skip.
import type { ReadsReason } from './types'

export class ReadsFailure extends Error {
  constructor(readonly reason: ReadsReason) {
    super(reason)
  }
}

/** Waits at most `ms` for `work`; past that it fails with `timeout`. */
export async function withTimeout<T>(work: Promise<T>, ms: number): Promise<T> {
  let timer: ReturnType<typeof setTimeout> | undefined
  const limit = new Promise<never>((_resolve, reject) => {
    timer = setTimeout(() => {
      reject(new ReadsFailure('timeout'))
    }, ms)
  })

  try {
    return await Promise.race([work, limit])
  } finally {
    clearTimeout(timer)
  }
}
