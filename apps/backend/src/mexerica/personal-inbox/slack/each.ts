// Work on a list, a few at a time; one that fails is logged and does not stop the others.
import { logError } from '@/lib/observability'

export const CONCURRENCY = 8

export async function eachInParallel<T>(items: T[], work: (item: T) => Promise<unknown>) {
  let next = 0
  const worker = async () => {
    while (next < items.length) {
      await work(items[next++]!).catch((error: unknown) => {
        logError('mexerica.personal_inbox.slack.recovery', error)
      })
    }
  }

  await Promise.all(Array.from({ length: Math.min(CONCURRENCY, items.length) }, worker))
}
