import { randomInt } from 'node:crypto'

const MAX_ATTEMPTS = 6

/** Runs `fn` again, with growing pauses, while it fails with an error `isRateLimit` recognizes. */
export async function withRateLimitRetry<T>(
  isRateLimit: (error: unknown) => boolean,
  fn: () => Promise<T>,
): Promise<T> {
  for (let i = 0; ; i++) {
    try {
      return await fn()
    } catch (e) {
      if (!isRateLimit(e) || i === MAX_ATTEMPTS - 1) throw e
      // The jitter is essential: without it a region sweep that trips the limit at once
      // retries in lockstep, re-bursting every wave and starving concurrent calls.
      const backoff = 300 * 2 ** i + randomInt(400)

      await new Promise((r) => setTimeout(r, Math.min(backoff, 4000)))
    }
  }
}
