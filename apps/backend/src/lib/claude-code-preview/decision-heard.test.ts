// Modified by Guilherme Vasques Ltda for Mexerica. See NOTICE.
import { AsyncLocalStorage } from 'node:async_hooks'

import { afterEach, beforeEach, expect, test } from 'bun:test'

import { AppError } from '@/lib/errors'
import { useRedis } from '@/lib/test/doubles/redis'
import { useFakeRuntimeRequests } from '@/lib/test/doubles/runtime-request-store'

import type { PreviewWait, PreviewWaitKind } from './decision-waiter'

useRedis({ redisEnabled: () => false, withRedis: async () => null })

const {
  awaitPreviewDecision,
  registerPreviewWait,
  resetLocalPreviewWaits,
  resolvePreviewDecision,
  settlePreviewDecision,
} = await import('./decision-waiter')
const { decisionListenerCount, onDecisionHeard } = await import('./decision-heard')
const { watchPreviewTurnPauses } = await import('./preview-turn-pause')

const requests = useFakeRuntimeRequests()
const session = { userId: 'u1', sessionId: 'conv-heard' }
const turns: { controller: AbortController; watching: Promise<void> }[] = []

beforeEach(() => resetLocalPreviewWaits())
afterEach(async () => {
  for (const { controller, watching } of turns.splice(0)) {
    controller.abort()
    await watching
  }
  expect(decisionListenerCount(session.sessionId)).toBe(0)
})

function turn(onResume: (wait: PreviewWait) => void | Promise<void>) {
  const controller = new AbortController()
  const watching = watchPreviewTurnPauses({
    ...session,
    signal: controller.signal,
    pollMs: 1,
    onPause: () => {},
    onResume,
  })

  turns.push({ controller, watching })

  return controller
}

/** A card that is asked, answered on a new stream and read by the call that waits for it. */
async function answer(kind: PreviewWaitKind, userId = session.userId) {
  const { waitId } = await registerPreviewWait({ ...session, userId, kind })

  await resolvePreviewDecision({
    ...session,
    userId,
    waitId,
    payload: { decision: 'approved' },
    streamId: 'st-2',
  })

  return awaitPreviewDecision({ ...session, userId, waitId })
}

const approved = { timedOut: false, decision: { payload: { decision: 'approved' } } }

test.each([
  [
    'throws',
    () => {
      throw new AppError(503, 'server_draining', 'Server is shutting down; please retry')
    },
  ],
  ['rejects', () => Promise.reject(new Error('no stream'))],
])('a turn that %s when it is told still leaves the call its approval', async (_how, fail) => {
  let told = 0

  // Its list never comes, so only the waiting call can tell it.
  const list = requests.hold('list')

  turn(() => {
    told++

    return fail()
  })
  expect(await answer('authorization-rule')).toMatchObject(approved)
  expect(told).toBe(1)
  expect(requests.records.size).toBe(0)
  list.release()
})

test("an agent permission and another person's request do not move the turn", async () => {
  const resumed: string[] = []

  turn((wait) => {
    resumed.push(`${wait.kind}:${wait.userId}`)
  })

  expect(await answer('agent-permission')).toMatchObject(approved)
  expect(await answer('authorization-rule', 'u2')).toMatchObject(approved)
  expect(resumed).toEqual([])
})

test('a deadline that passes is told too, and the call still times out', async () => {
  const heard: (true | undefined)[] = []
  const { waitId } = await registerPreviewWait({ ...session, kind: 'client-tool' })

  await settlePreviewDecision({ ...session, waitId, payload: {} }, true)
  const stop = onDecisionHeard(session.sessionId, (_wait, decision) => {
    heard.push(decision.timedOut)
  })

  expect(await awaitPreviewDecision({ ...session, waitId })).toEqual({
    timedOut: true,
    reason: 'timeout',
  })
  expect(heard).toEqual([true])
  stop()
})

test('a call that is stopped tells nobody, even with an answer stored', async () => {
  const heard: string[] = []
  const stop = onDecisionHeard(session.sessionId, (wait) => {
    heard.push(wait.waitId)
  })
  const { waitId } = await registerPreviewWait({ ...session, kind: 'authorization-rule' })

  await resolvePreviewDecision({ ...session, waitId, payload: { decision: 'approved' } })
  expect(await awaitPreviewDecision({ ...session, waitId, signal: AbortSignal.abort() })).toEqual({
    timedOut: true,
    reason: 'aborted',
  })
  expect(heard).toEqual([])
  stop()
})

test('a stopped turn hears nothing and leaves no listener', async () => {
  const resumed: string[] = []
  const controller = turn((wait) => {
    resumed.push(wait.waitId)
  })

  expect(decisionListenerCount(session.sessionId)).toBe(1)
  controller.abort()
  expect(await answer('authorization-rule')).toMatchObject(approved)
  await turns[0]?.watching
  expect(resumed).toEqual([])
  expect(decisionListenerCount(session.sessionId)).toBe(0)
})

test("the turn opens its stream in its own context, not the answering request's", async () => {
  const scope = new AsyncLocalStorage<string>()
  const seen: (string | undefined)[] = []

  scope.run('turn', () =>
    turn(() => {
      seen.push(scope.getStore())
    }),
  )
  await scope.run('tool call', () => answer('authorization-rule'))
  expect(seen).toEqual(['turn'])
})
