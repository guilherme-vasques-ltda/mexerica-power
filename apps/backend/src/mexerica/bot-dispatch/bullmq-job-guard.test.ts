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

  test('verifyEnqueuedJobOnQueue catches silent BullMQ jobId deduplication by another producer and rejects failed/unknown jobs', async () => {
    // BullMQ queue.add returns caller's local bot-dispatch Job object, while Redis actually retains resource_webhook's job!
    const callerReturnedJob = makeJob(
      'bot-dispatch-turn',
      { producer: 'bot_dispatch', botSessionId: 'b1', deliveryId: 'd1' },
      ['waiting'],
    )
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
        callerReturnedJob,
      ),
    ).rejects.toBeInstanceOf(QueuedJobProducerConflictError)

    // Pre-existing failed job under same jobId cannot confirm admission.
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
        callerReturnedJob,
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
        callerReturnedJob,
      ),
    ).resolves.toBeUndefined()
  })
})
