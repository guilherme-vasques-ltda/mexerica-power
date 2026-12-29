import { afterEach, beforeEach, describe, expect, test } from 'bun:test'

import { useRedis } from '@/lib/test/doubles/redis'
import { useFakeRuntimeRequests } from '@/lib/test/doubles/runtime-request-store'
import { pushedRequests } from '@/mexerica/decision-cards/pushed-requests'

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

describe('watchPreviewTurnPauses with a runtime that pushes its requests', () => {
  const NEVER = 60_000
  const some = (ms = 40) => new Promise((resolve) => setTimeout(resolve, ms))
  const turns: { stop: () => Promise<void> }[] = []

  afterEach(async () => {
    for (const turn of turns.splice(0)) await turn.stop()
  })

  /** A turn that already heard that nothing is open, and has looked once. */
  async function quietTurn(safetyMs = NEVER) {
    const events: string[] = []
    const pushed = pushedRequests(safetyMs)
    const controller = new AbortController()

    pushed.heard([])
    const watching = watchPreviewTurnPauses({
      ...session,
      signal: controller.signal,
      pollMs: 1,
      pushed,
      onPause: ({ waitId }) => {
        events.push(`pause:${waitId}`)
      },
      onResume: ({ waitId }, { payload }) => {
        events.push(`resume:${waitId}:${String(payload.decision ?? payload.reason)}`)
      },
    })

    turns.push({
      stop: () => {
        controller.abort()

        return watching
      },
    })
    await some()

    return {
      events,
      /** What the runtime pushes: every request nobody answered yet, whoever it is for. */
      push: async () => {
        pushed.heard(
          [...requests.records.values()].filter((r) => !r.decision).map(({ wait }) => wait),
        )
        await some()
      },
    }
  }
  const card = (waitId: string, more: Partial<Parameters<typeof registerPreviewWait>[0]> = {}) =>
    registerPreviewWait({ ...session, kind: 'authorization-rule', waitId, ...more })
  const answer = (waitId: string, decision = 'approved') =>
    resolvePreviewDecision({ ...session, waitId, payload: { decision }, streamId: 'st-9' })

  test('does not ask while nothing is open, however often the same list is pushed', async () => {
    const turn = await quietTurn()

    for (let n = 0; n < 5; n++) await turn.push()
    expect(requests.lists()).toBe(1)
  })

  test.each(['client-tool', 'permission-grant', 'authorization-rule'] as const)(
    'a pushed %s pauses the turn, its answer resumes it, and the turn is quiet again',
    async (kind) => {
      const turn = await quietTurn()

      await card('a', { kind })
      await turn.push()
      expect(turn.events).toEqual(['pause:a'])
      await answer('a')
      await turn.push()
      expect(turn.events).toEqual(['pause:a', 'resume:a:approved'])
      const lists = requests.lists()

      await some()
      expect(requests.lists()).toBe(lists)
    },
  )

  test('a card that replaces another is seen, though as many are open', async () => {
    const turn = await quietTurn()

    await card('a')
    await turn.push()
    await answer('a', 'rejected')
    await card('b')
    await turn.push()
    expect(turn.events).toEqual(['pause:a', 'pause:b', 'resume:a:rejected'])
  })

  test('an answer nobody pushed still resumes a turn that is paused', async () => {
    const turn = await quietTurn()

    await card('a')
    await turn.push()
    await answer('a', 'rejected')
    await some()
    expect(turn.events).toEqual(['pause:a', 'resume:a:rejected'])
  })

  test('a card whose push got lost is seen by the next safety look', async () => {
    const turn = await quietTurn(20)

    await card('a')
    await some(80)
    expect(turn.events).toEqual(['pause:a'])
    await answer('a')
    await some()
    expect(turn.events).toEqual(['pause:a', 'resume:a:approved'])
  })

  test('a card pushed while a look is on its way is looked for again', async () => {
    const turn = await quietTurn()
    const inFlight = requests.hold('list')

    await card('other', { userId: 'u2' })
    await turn.push()
    await inFlight.taken
    await card('a')
    await turn.push()
    inFlight.release()
    await some()
    expect(turn.events).toEqual(['pause:a'])
  })

  test('a look that failed is repeated without another push', async () => {
    const turn = await quietTurn()

    await card('a')
    requests.disconnect()
    await turn.push()
    expect(turn.events).toEqual([])
    requests.reconnect()
    await some()
    expect(turn.events).toEqual(['pause:a'])
  })

  test('a runtime that pushes no list is asked as before', async () => {
    const pushed = pushedRequests(NEVER)
    const asked = pushed.next(1, true, new AbortController().signal).then(() => 'asked')

    pushed.heard()
    expect(await Promise.race([asked, some(2_000)])).toBe('asked')
  })

  test('a turn that ends does not wait for the safety look', async () => {
    const pushed = pushedRequests()
    const controller = new AbortController()

    pushed.heard([])
    const ended = pushed.next(1, true, controller.signal).then(() => 'ended')

    expect(await Promise.race([ended, some()])).toBeUndefined()
    controller.abort()
    expect(await Promise.race([ended, some(2_000)])).toBe('ended')
  })
})

const requests = useFakeRuntimeRequests()
