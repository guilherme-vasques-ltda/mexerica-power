import { beforeEach, describe, expect, test } from 'bun:test'

import { useRedis } from '@/lib/test/doubles/redis'
import { useFakeRuntimeRequests } from '@/lib/test/doubles/runtime-request-store'

useRedis({ redisEnabled: () => false, withRedis: async () => null })

const {
  awaitPreviewDecision,
  registerPreviewWait,
  resetLocalPreviewWaits,
  resolvePreviewDecision,
} = await import('./decision-waiter')
const { watchPreviewTurnPauses } = await import('./preview-turn-pause')

beforeEach(() => resetLocalPreviewWaits())

const session = { userId: 'u1', sessionId: 'conv-1' }
const parked = () => registerPreviewWait({ ...session, kind: 'authorization-rule' })

/** The person answers and the waiting call reads it, and deletes the request, before the watcher looks. */
async function answeredFirst(
  waitId: string,
  answer: { decision?: string; streamId?: string } = { streamId: 'st-9' },
) {
  const { decision = 'approved', ...stream } = answer

  await resolvePreviewDecision({ ...session, waitId, payload: { decision }, ...stream })

  return awaitPreviewDecision({ ...session, waitId })
}

function watch(events: string[], onPause: (waitId: string) => void | Promise<void> = () => {}) {
  const controller = new AbortController()
  const watching = watchPreviewTurnPauses({
    ...session,
    signal: controller.signal,
    pollMs: 1,
    onPause: (wait) => {
      events.push('pause')

      return onPause(wait.waitId)
    },
    onResume: (_wait, decision) => {
      events.push(`resume:${String(decision.payload.decision)}:${String(decision.streamId)}`)
    },
  })

  return {
    /** Whatever the watcher was doing is over: it asked for a new list and got it. */
    settled: () => requests.hold('list'),
    stop: () => {
      controller.abort()

      return watching
    },
  }
}

describe('watchPreviewTurnPauses', () => {
  test('reports each wait once as a pause and once as a resume, leaving agent permissions to the bridge', async () => {
    const events: string[] = []
    const controller = new AbortController()
    const watching = watchPreviewTurnPauses({
      userId: 'u1',
      sessionId: 'conv-1',
      signal: controller.signal,
      pollMs: 5,
      onPause: (wait) => {
        events.push(`pause:${wait.kind}`)
      },
      onResume: (wait, decision) => {
        events.push(`resume:${wait.kind}:${String(decision.streamId)}`)
      },
    })

    await registerPreviewWait({
      userId: 'u1',
      sessionId: 'conv-1',
      kind: 'agent-permission',
      ref: 'tool-1',
    })
    const wait = await registerPreviewWait({
      userId: 'u1',
      sessionId: 'conv-1',
      kind: 'permission-grant',
    })

    await new Promise((resolve) => setTimeout(resolve, 30))
    await resolvePreviewDecision({
      userId: 'u1',
      sessionId: 'conv-1',
      waitId: wait.waitId,
      payload: { decision: 'approved' },
      streamId: 'st-9',
    })
    await new Promise((resolve) => setTimeout(resolve, 30))
    controller.abort()
    await watching

    expect(events).toEqual(['pause:permission-grant', 'resume:permission-grant:st-9'])
  })

  test.each([
    ['approved', 'st-9'],
    ['rejected', 'st-9'],
    ['approved', undefined],
  ])(
    'the call that reads its %s answer first resumes the turn (new stream: %p)',
    async (decision, streamId) => {
      const events: string[] = []
      const heard = Promise.withResolvers<string[]>()
      const { waitId } = await parked()
      const watcher = watch(events, async () => {
        expect(await answeredFirst(waitId, { decision, streamId })).toMatchObject({
          timedOut: false,
          decision: { payload: { decision } },
        })
        heard.resolve([...events])
      })

      expect(await heard.promise).toEqual(['pause', `resume:${decision}:${String(streamId)}`])
      const next = watcher.settled()

      await next.taken
      next.release()
      await watcher.stop()
      expect(events).toHaveLength(2)
    },
  )

  test('an answer with a stream that beats the list resumes once and never pauses after it', async () => {
    const events: string[] = []
    const inFlight = requests.hold('list')
    const { waitId } = await parked()
    const watcher = watch(events)

    await inFlight.taken
    await answeredFirst(waitId)
    expect(events).toEqual(['resume:approved:st-9'])
    const next = watcher.settled()

    inFlight.release()
    await next.taken
    next.release()
    await watcher.stop()
    expect(events).toEqual(['resume:approved:st-9'])
  })

  test('an answer without a stream that beats the list leaves the open stream alone', async () => {
    const events: string[] = []
    const inFlight = requests.hold('list')
    const { waitId } = await parked()
    const watcher = watch(events)

    await inFlight.taken
    await answeredFirst(waitId, {})
    const next = watcher.settled()

    inFlight.release()
    await next.taken
    next.release()
    await watcher.stop()
    expect(events).toEqual([])
  })

  test('an answer both loops read resumes once', async () => {
    const events: string[] = []
    const { waitId } = await parked()
    const paused = Promise.withResolvers<ReturnType<typeof requests.hold>>()
    const watcher = watch(events, async () => {
      await resolvePreviewDecision({ ...session, waitId, payload: {}, streamId: 'st-9' })
      paused.resolve(requests.hold('read'))
    })
    const reading = await paused.promise

    await reading.taken
    await awaitPreviewDecision({ ...session, waitId })
    const next = watcher.settled()

    reading.release()
    await next.taken
    next.release()
    await watcher.stop()
    expect(events).toEqual(['pause', 'resume:undefined:st-9'])
  })
})

const requests = useFakeRuntimeRequests()
