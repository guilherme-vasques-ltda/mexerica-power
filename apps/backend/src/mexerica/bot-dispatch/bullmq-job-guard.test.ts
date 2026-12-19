import { describe, expect, test } from 'bun:test'

import {
  enqueueVerifiedJobOnQueue,
  inspectQueuedJobOnQueue,
  isPositiveExecutionResult,
  jobInstanceFingerprint,
  QueuedJobProducerConflictError,
  REMOVE_STALE_COMPLETED_JOB_LUA,
  resolveJobProducer,
  verifyEnqueuedJobOnQueue,
} from './bullmq-job-guard'

import type { BullJobLike, BullQueueLike, ExpectedStaleJobMatch } from './bullmq-job-guard'

function makeJob(
  name: string,
  data: Record<string, unknown>,
  states: string[],
  returnvalue?: unknown,
): BullJobLike {
  let idx = 0

  return {
    id: 'job-1',
    name,
    data,
    returnvalue,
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

  test('requires positive executed=true returnvalue for completed jobs and unblocks discarded completed shells on re-enqueue', async () => {
    // 1. Completed job without positive returnvalue -> `not_executed` (never `admitted`).
    const discardedCompleted = makeJob(
      'bot-dispatch-turn',
      { producer: 'bot_dispatch', enqueueNonce: 'n1', botSessionId: 'b1', deliveryId: 'd1' },
      ['completed'],
      { executed: false, producer: 'bot_dispatch', jobId: 'job-1', reason: 'delivery_conflict' },
    )

    expect(
      await inspectQueuedJobOnQueue({ getJob: () => Promise.resolve(discardedCompleted) }, 'job-1'),
    ).toEqual({ kind: 'not_executed', source: 'bot_dispatch', state: 'completed' })

    const emptyReturnCompleted = makeJob(
      'bot-dispatch-turn',
      { producer: 'bot_dispatch', enqueueNonce: 'n1', botSessionId: 'b1', deliveryId: 'd1' },
      ['completed'],
    )

    expect(
      await inspectQueuedJobOnQueue(
        { getJob: () => Promise.resolve(emptyReturnCompleted) },
        'job-1',
      ),
    ).toEqual({ kind: 'not_executed', source: 'bot_dispatch', state: 'completed' })

    // 2. Completed job WITH positive executed=true matching producer, jobId, and enqueueNonce -> `admitted`.
    const positiveCompleted = makeJob(
      'bot-dispatch-turn',
      { producer: 'bot_dispatch', enqueueNonce: 'n1', botSessionId: 'b1', deliveryId: 'd1' },
      ['completed'],
      { executed: true, producer: 'bot_dispatch', jobId: 'job-1', enqueueNonce: 'n1' },
    )

    expect(
      await inspectQueuedJobOnQueue({ getJob: () => Promise.resolve(positiveCompleted) }, 'job-1'),
    ).toEqual({ kind: 'admitted', source: 'bot_dispatch', state: 'completed' })

    // 3. Faithful BullMQ Queue deduplication: a discarded completed shell is removed before re-enqueueing
    // so a second producer can enqueue cleanly under the same jobId; a positively executed completed job is NOT removed.
    const jobs = new Map<string, BullJobLike>()
    let removedCount = 0
    const makeStoredJob = (
      id: string,
      name: string,
      data: unknown,
      state: string,
      returnvalue?: unknown,
    ): BullJobLike => ({
      id,
      name,
      data,
      returnvalue,
      getState: () => Promise.resolve(state),
    })
    const queue: BullQueueLike = {
      getJob: (id) => Promise.resolve(jobs.get(id)),
      add: (name, data, opts) => {
        const id = String(opts.jobId)

        // Exact BullMQ behavior: silently ignore add when jobId already exists in Redis.
        if (!jobs.has(id)) {
          jobs.set(id, makeStoredJob(id, name, data, 'waiting'))
        }

        return Promise.resolve(makeStoredJob(id, name, data, 'waiting'))
      },
      removeIfMatches: async (id: string, expected: ExpectedStaleJobMatch) => {
        const current = jobs.get(id)

        if (!current) return false
        const source = resolveJobProducer(current)

        if (!source) return false
        const state = await current.getState()

        if (state !== 'completed' || isPositiveExecutionResult(current, source)) return false
        if (jobInstanceFingerprint(current, source) !== expected.fingerprint) return false
        removedCount += 1
        jobs.delete(id)

        return true
      },
    }

    jobs.set(
      'shared-1',
      makeStoredJob(
        'shared-1',
        'bot-dispatch-turn',
        { producer: 'bot_dispatch', enqueueNonce: 'n1', botSessionId: 'b1', deliveryId: 'd1' },
        'completed',
        {
          executed: false,
          producer: 'bot_dispatch',
          jobId: 'shared-1',
          reason: 'delivery_conflict',
        },
      ),
    )

    await enqueueVerifiedJobOnQueue(
      queue,
      'resource-session-turn',
      { producer: 'resource_webhook', enqueueNonce: 'n2', sessionId: 's1', resourceId: 'r1' },
      { jobId: 'shared-1' },
      'resource_webhook',
    )
    expect(removedCount).toBe(1)
    expect(await inspectQueuedJobOnQueue(queue, 'shared-1')).toEqual({
      kind: 'admitted',
      source: 'resource_webhook',
      state: 'waiting',
    })

    // Positively executed completed job from bot_dispatch is preserved and raises producer conflict!
    jobs.set(
      'shared-2',
      makeStoredJob(
        'shared-2',
        'bot-dispatch-turn',
        { producer: 'bot_dispatch', enqueueNonce: 'n3', botSessionId: 'b1', deliveryId: 'd2' },
        'completed',
        { executed: true, producer: 'bot_dispatch', jobId: 'shared-2', enqueueNonce: 'n3' },
      ),
    )
    await expect(
      enqueueVerifiedJobOnQueue(
        queue,
        'resource-session-turn',
        { producer: 'resource_webhook', enqueueNonce: 'n4', sessionId: 's1', resourceId: 'r1' },
        { jobId: 'shared-2' },
        'resource_webhook',
      ),
    ).rejects.toBeInstanceOf(QueuedJobProducerConflictError)
    expect(removedCount).toBe(1)
  })

  test('fenced stale-shell removal NEVER deletes a concurrent replacement job on the same jobId (atomic Redis Lua & no un-fenced remove fallback)', async () => {
    const jobs = new Map<string, BullJobLike>()
    const evalCalls: (string | number)[][] = []
    let releaseProducer1Remove!: () => void
    const producer1PausedAtRemove = new Promise<void>((resolve) => {
      releaseProducer1Remove = resolve
    })
    let producer1EnteredRemove!: () => void
    const waitProducer1AtRemove = new Promise<void>((resolve) => {
      producer1EnteredRemove = resolve
    })
    let firstEvalPaused = false
    const makeStored = (
      id: string,
      name: string,
      data: Record<string, unknown>,
      state: string,
      returnvalue?: unknown,
    ): BullJobLike => ({
      id,
      name,
      data,
      returnvalue,
      getState: () => Promise.resolve(state),
    })

    // Initial state: stale completed bot_dispatch shell (`enqueueNonce: 'old'`, `executed: false`).
    jobs.set(
      'shared-race',
      makeStored(
        'shared-race',
        'bot-dispatch-turn',
        { producer: 'bot_dispatch', enqueueNonce: 'old', botSessionId: 'b1', deliveryId: 'd1' },
        'completed',
        { executed: false, producer: 'bot_dispatch', jobId: 'shared-race', reason: 'denied' },
      ),
    )

    // Faithful Redis Lua simulation: checks ZSCORE completed + name + producer + enqueueNonce + not executed=true atomically!
    const queue: BullQueueLike = {
      getJob: (id) => Promise.resolve(jobs.get(id)),
      add: (name, data, opts) => {
        const id = String(opts.jobId)
        const d = data as Record<string, unknown>

        if (!jobs.has(id)) {
          const initialState = d.producer === 'resource_webhook' ? 'delayed' : 'waiting'

          jobs.set(id, makeStored(id, name, d, initialState))
        }

        return Promise.resolve(makeStored(id, name, d, 'waiting'))
      },
      toKey: (type) => `bull:agent-trigger:${type}`,
      client: Promise.resolve({
        eval: async (script: string, numkeys: number, ...args: (string | number)[]) => {
          expect(script).toBe(REMOVE_STALE_COMPLETED_JOB_LUA)
          expect(numkeys).toBe(3)
          evalCalls.push(args)
          const [, , , jobId, expectedName, expectedProducer, expectedNonce] = args

          if (!firstEvalPaused && expectedNonce === 'old') {
            firstEvalPaused = true
            producer1EnteredRemove()
            await producer1PausedAtRemove
          }
          const current = jobs.get(String(jobId))

          if (!current) return 0
          const state = await current.getState()
          const source = resolveJobProducer(current)
          const curData = (current.data ?? {}) as Record<string, unknown>
          const curNonce = typeof curData.enqueueNonce === 'string' ? curData.enqueueNonce : ''

          if (
            state !== 'completed' ||
            !source ||
            current.name !== expectedName ||
            source !== expectedProducer ||
            curNonce !== expectedNonce ||
            isPositiveExecutionResult(current, source)
          ) {
            return 0
          }
          jobs.delete(String(jobId))

          return 1
        },
      }),
    }

    // 1. Producer 1 (`bot_dispatch`, 'late') inspects stale 'old' shell and pauses right before atomic Lua executes.
    const producer1Promise = enqueueVerifiedJobOnQueue(
      queue,
      'bot-dispatch-turn',
      { producer: 'bot_dispatch', enqueueNonce: 'late', botSessionId: 'b1', deliveryId: 'd1' },
      { jobId: 'shared-race' },
      'bot_dispatch',
    )

    await waitProducer1AtRemove

    // 2. Concurrently, Producer 2 (`resource_webhook`, 'new') removes stale 'old' shell and enqueues its 'delayed' job!
    await enqueueVerifiedJobOnQueue(
      queue,
      'resource-session-turn',
      { producer: 'resource_webhook', enqueueNonce: 'new', sessionId: 's1', resourceId: 'r1' },
      { jobId: 'shared-race' },
      'resource_webhook',
    )

    // 3. Resume Producer 1's paused removal: Lua sees 'delayed' + nonce 'new' !== 'old' -> returns 0 (does NOT delete Producer 2!).
    releaseProducer1Remove()
    await expect(producer1Promise).rejects.toBeInstanceOf(QueuedJobProducerConflictError)

    // Producer 2's replacement job MUST remain completely untouched!
    expect(await inspectQueuedJobOnQueue(queue, 'shared-race')).toEqual({
      kind: 'admitted',
      source: 'resource_webhook',
      state: 'delayed',
    })
    expect((jobs.get('shared-race')?.data as Record<string, unknown>).enqueueNonce).toBe('new')
    expect(evalCalls.length).toBeGreaterThanOrEqual(2)

    // 4. An un-fenced queue (only `job.remove()`, no `client.eval` or `removeIfMatches`) MUST NEVER call `job.remove()`.
    let unfencedRemoveCalls = 0
    const unfencedJob: BullJobLike = {
      id: 'unfenced-1',
      name: 'bot-dispatch-turn',
      data: { producer: 'bot_dispatch', enqueueNonce: 'old', botSessionId: 'b1', deliveryId: 'd1' },
      returnvalue: { executed: false, producer: 'bot_dispatch', jobId: 'unfenced-1', reason: 'x' },
      getState: () => Promise.resolve('completed'),
      remove: () => {
        unfencedRemoveCalls += 1

        return Promise.resolve()
      },
    }
    const unfencedQueue: BullQueueLike = {
      getJob: () => Promise.resolve(unfencedJob),
      add: () => Promise.resolve(unfencedJob),
    }

    await expect(
      enqueueVerifiedJobOnQueue(
        unfencedQueue,
        'resource-session-turn',
        { producer: 'resource_webhook', enqueueNonce: 'new', sessionId: 's1', resourceId: 'r1' },
        { jobId: 'unfenced-1' },
        'resource_webhook',
      ),
    ).rejects.toThrow('could not be verified as admitted (not_executed)')
    expect(unfencedRemoveCalls).toBe(0)
  })
})
