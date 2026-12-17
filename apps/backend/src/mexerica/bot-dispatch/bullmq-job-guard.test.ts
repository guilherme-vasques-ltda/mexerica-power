import { describe, expect, test } from 'bun:test'

import {
  inspectQueuedJobOnQueue,
  QueuedJobProducerConflictError,
  verifyEnqueuedJobOnQueue,
} from './bullmq-job-guard'

import type { BullJobLike } from './bullmq-job-guard'

function makeJob(name: string, data: Record<string, unknown>, states: string[]): BullJobLike {
  let idx = 0

  return {
    id: 'job-1',
    name,
    data,
    getState: () => Promise.resolve(states[Math.min(idx++, states.length - 1)] ?? 'unknown'),
  }
}

describe('bullmq-job-guard — conclusive state inspection & post-add producer verification', () => {
  test('never treats failed or unknown BullMQ job states as admitted, and re-inspects once on unknown', async () => {
    const failedJob = makeJob(
      'resource-session-turn',
      { producer: 'resource_webhook', sessionId: 's1', resourceId: 'r1' },
      ['failed'],
    )

    expect(
      await inspectQueuedJobOnQueue({ getJob: () => Promise.resolve(failedJob) }, 'job-1'),
    ).toEqual({ kind: 'failed', source: 'resource_webhook', state: 'failed' })

    // Persistent `unknown` stays inconclusive (never promoted to admitted or missing).
    const persistentUnknown = makeJob(
      'bot-dispatch-turn',
      { producer: 'bot_dispatch', botSessionId: 'b1', deliveryId: 'd1' },
      ['unknown', 'unknown'],
    )

    expect(
      await inspectQueuedJobOnQueue({ getJob: () => Promise.resolve(persistentUnknown) }, 'job-1'),
    ).toEqual({ kind: 'inconclusive', source: 'bot_dispatch', state: 'unknown' })

    // `unknown` that disappears on re-inspect resolves conclusively to `missing`.
    let calls = 0

    expect(
      await inspectQueuedJobOnQueue(
        {
          getJob: () =>
            Promise.resolve(
              calls++ === 0
                ? makeJob(
                    'bot-dispatch-turn',
                    { producer: 'bot_dispatch', botSessionId: 'b1', deliveryId: 'd1' },
                    ['unknown'],
                  )
                : undefined,
            ),
        },
        'job-1',
      ),
    ).toEqual({ kind: 'missing' })

    // `unknown` that settles to `waiting` on re-inspect resolves to `admitted`.
    const settlingJob = makeJob(
      'bot-dispatch-turn',
      { producer: 'bot_dispatch', botSessionId: 'b1', deliveryId: 'd1' },
      ['unknown', 'waiting'],
    )

    expect(
      await inspectQueuedJobOnQueue({ getJob: () => Promise.resolve(settlingJob) }, 'job-1'),
    ).toEqual({ kind: 'admitted', source: 'bot_dispatch', state: 'waiting' })

    // Mismatched job name vs producer metadata is rejected as inconclusive.
    const mismatched = makeJob(
      'bot-dispatch-turn',
      { producer: 'resource_webhook', botSessionId: 'b1', deliveryId: 'd1' },
      ['waiting'],
    )

    expect(
      await inspectQueuedJobOnQueue({ getJob: () => Promise.resolve(mismatched) }, 'job-1'),
    ).toEqual({ kind: 'inconclusive', state: 'unknown_producer' })
  })

  test('verifyEnqueuedJobOnQueue catches silent BullMQ jobId deduplication by another producer in admitted state, and NEVER throws producer conflict for foreign failed jobs', async () => {
    // BullMQ silently retained resource_webhook's delayed job under the shared jobId.
    const retainedResourceJob = makeJob(
      'resource-session-turn',
      { producer: 'resource_webhook', sessionId: 's1', resourceId: 'r1' },
      ['delayed'],
    )

    await expect(
      verifyEnqueuedJobOnQueue(
        { getJob: () => Promise.resolve(retainedResourceJob) },
        'shared-job-id',
        'bot_dispatch',
      ),
    ).rejects.toBeInstanceOf(QueuedJobProducerConflictError)

    // Foreign producer job in `failed` state MUST NOT throw QueuedJobProducerConflictError
    // (must never promote the Mongo reservation to `dispatched` or return `duplicate_delivery`).
    const failedForeignJob = makeJob(
      'resource-session-turn',
      { producer: 'resource_webhook', sessionId: 's1', resourceId: 'r1' },
      ['failed'],
    )
    let foreignFailedError: unknown

    try {
      await verifyEnqueuedJobOnQueue(
        { getJob: () => Promise.resolve(failedForeignJob) },
        'shared-job-id',
        'bot_dispatch',
      )
    } catch (error) {
      foreignFailedError = error
    }
    expect(foreignFailedError).toBeInstanceOf(Error)
    expect(foreignFailedError).not.toBeInstanceOf(QueuedJobProducerConflictError)
    expect((foreignFailedError as Error).message).toContain(
      'could not be verified as admitted (failed)',
    )

    // Same-producer failed job under same jobId cannot confirm admission either.
    const failedSameProducer = makeJob(
      'bot-dispatch-turn',
      { producer: 'bot_dispatch', botSessionId: 'b1', deliveryId: 'd1' },
      ['failed'],
    )

    await expect(
      verifyEnqueuedJobOnQueue(
        { getJob: () => Promise.resolve(failedSameProducer) },
        'shared-job-id',
        'bot_dispatch',
      ),
    ).rejects.toThrow('could not be verified as admitted (failed)')

    // Matching producer in active/waiting state succeeds cleanly.
    const validJob = makeJob(
      'bot-dispatch-turn',
      { producer: 'bot_dispatch', botSessionId: 'b1', deliveryId: 'd1' },
      ['waiting'],
    )

    await expect(
      verifyEnqueuedJobOnQueue(
        { getJob: () => Promise.resolve(validJob) },
        'shared-job-id',
        'bot_dispatch',
      ),
    ).resolves.toBeUndefined()
  })

  test('never pairs an old foreign job producer with a replacement job state when replaced mid-read', async () => {
    const oldForeignJob = makeJob(
      'resource-session-turn',
      {
        producer: 'resource_webhook',
        enqueueNonce: 'nonce-old',
        sessionId: 's1',
        resourceId: 'r1',
      },
      // Simulates BullMQ reading `waiting` from the replacement job that now occupies the same jobId!
      ['waiting'],
    )
    const newBotJob = makeJob(
      'bot-dispatch-turn',
      { producer: 'bot_dispatch', enqueueNonce: 'nonce-new', botSessionId: 'b1', deliveryId: 'd1' },
      ['waiting'],
    )

    // 1. Replaced between 1st getJob (foreign) and 2nd getJob (bot_dispatch), then stable on retry:
    // MUST NOT return resource_webhook/waiting; returns consistent bot_dispatch/waiting!
    const sequence = [oldForeignJob, newBotJob, newBotJob, newBotJob]
    let idx = 0

    expect(
      await inspectQueuedJobOnQueue(
        { getJob: () => Promise.resolve(sequence[Math.min(idx++, sequence.length - 1)]) },
        'shared-job-id',
      ),
    ).toEqual({ kind: 'admitted', source: 'bot_dispatch', state: 'waiting' })

    // 2. Continuously replaced across both attempts: returns `inconclusive` (`job_replaced`), never admitted!
    let flip = 0

    expect(
      await inspectQueuedJobOnQueue(
        {
          getJob: () => Promise.resolve(flip++ % 2 === 0 ? oldForeignJob : newBotJob),
        },
        'shared-job-id',
      ),
    ).toEqual({ kind: 'inconclusive', state: 'job_replaced' })
  })
})
