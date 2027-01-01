// A server may die, or a cleanup may run, at any moment around a yes. The call never runs once the
// cleanup has its card, and the Agent never hears that nothing ran when nobody can say so.
import '@/routes/agent'

import { afterAll, afterEach, beforeAll, expect, setSystemTime, test } from 'bun:test'
import { randomBytes, randomUUID } from 'node:crypto'

import { agentConversations } from '@/lib/agent/db/shared'
import { drainPendingUserMessages } from '@/lib/agent/pending-messages'
import { closeDb, connectDb } from '@/lib/db'
import { useIdentity } from '@/lib/test/doubles/identity'
import { useFakeRuntimeRequests } from '@/lib/test/doubles/runtime-request-store'

import { markOf } from '../payment-card/mark'
import { askedAlready } from '../payment-card/repeated'

import { YES_LEASE_MS } from './claimed-yes'
import { sweepLateAnswers } from './late-answer'
import { reconcileApprovalWaits } from './reconcile'
import { resumedApprovalWait } from './resumed-wait'

import type { PaymentMark } from '../payment-card/mark'

const mongo = test.skipIf(!process.env.TEST_MONGODB_URI)
const teamId = randomBytes(12).toString('hex')
const userId = randomBytes(12).toString('hex')
const later = () => new Date(Date.now() + 400_000)
const toolCall = { title: 'pay_invoice', input: { to: 'shop', amount: 10 } }

useFakeRuntimeRequests()
useIdentity({ getTeamMembership: async () => ({ role: 'MEMBER' }) as never })
const { expirePreviewWait, readPreviewRequest, registerPreviewWait, resolvePreviewDecision } =
  await import('@/lib/claude-code-preview/decision-waiter')
const { waitForPreviewDecision } = await import('@/lib/claude-code-preview/decision-wait-loop')
const { settlePreviewDecision } = await import('@/lib/claude-code-preview/decision-waiter')
const { notAsApproved } = await import('../payment-card/approved')

beforeAll(async () => {
  if (process.env.TEST_MONGODB_URI) await connectDb()
})
afterEach(() => {
  setSystemTime()
})
afterAll(async () => {
  if (!process.env.TEST_MONGODB_URI) return
  await agentConversations().deleteMany({ teamId })
  await closeDb()
})

/** A card the person said yes to. */
async function approved(payment?: (sessionId: string) => PaymentMark) {
  const sessionId = randomUUID()
  const now = new Date()

  await agentConversations().insertOne({
    sessionId,
    teamId,
    userId,
    title: 'Lost yes',
    firstMessage: 'Fixture',
    messageCount: 0,
    createdAt: now,
    lastActiveAt: now,
  })
  const asked = {
    userId,
    sessionId,
    ref: randomUUID(),
    toolCall,
    approvalCard: {
      toolName: 'pay_invoice',
      chatClosable: false,
      ...(payment && { payment: payment(sessionId) }),
    },
  }
  const wait = await registerPreviewWait({ ...asked, kind: 'agent-permission', timeoutMs: 45_000 })

  await resolvePreviewDecision({
    ...wait,
    payload: { decision: 'approved', resolutionId: 'click' },
  })

  return { asked, wait, sessionId }
}

type Hooks = { read?: () => Promise<unknown>; expire?: () => Promise<unknown> }

/** The turn that reads the answer; `after` runs once, right after that step. */
const turn = (wait: Awaited<ReturnType<typeof approved>>['wait'], after: Hooks = {}) =>
  waitForPreviewDecision(wait, {
    read: async (address) => {
      const found = await readPreviewRequest(address)
      const hook = after.read

      after.read = undefined
      await hook?.()

      return found
    },
    settle: settlePreviewDecision,
    expire: async (address) => {
      await expirePreviewWait(address)
      await after.expire?.()
    },
  })

const cleanup = async () => {
  await Promise.all([reconcileApprovalWaits(later()), reconcileApprovalWaits(later())])
  await sweepLateAnswers()
}
const cardOf = async (sessionId: string) =>
  (await agentConversations().findOne({ sessionId }))?.approvalCards?.[0]
const told = async (sessionId: string) =>
  (await drainPendingUserMessages(userId, sessionId)).map(({ renderedText }) => renderedText)

/** One notice, in doubt, whichever server gave it. */
async function expectDoubt(
  sessionId: string,
  words = 'it is not confirmed whether the operation ran',
) {
  const notices = await told(sessionId)

  expect(await cardOf(sessionId)).toMatchObject({ status: 'answered', decision: 'allow' })
  expect(notices).toHaveLength(1)
  expect(notices[0]).toContain(words)
  expect(notices[0]).toContain('Check what happened before repeating anything')
  expect(notices[0]).not.toContain('without running')
}

mongo('the turn that closes the card runs the call, and nobody is told otherwise', async () => {
  const { wait, sessionId } = await approved()
  const outcome = await turn(wait)

  expect(outcome).toMatchObject({
    timedOut: false,
    decision: { payload: { decision: 'approved' } },
  })
  if (!outcome.timedOut) outcome.sent?.()
  await Bun.sleep(1_200)
  await cleanup()
  expect(await cardOf(sessionId)).toMatchObject({ status: 'finished', decision: 'allow' })
  expect(await told(sessionId)).toEqual([])
})

mongo(
  'the cleanup that comes first, or between the read and the write, stops the call',
  async () => {
    for (const after of ['before', 'read'] as const) {
      const { wait, sessionId } = await approved()

      if (after === 'before') await cleanup()
      expect((await turn(wait, after === 'read' ? { read: cleanup } : {})).timedOut).toBe(true)
      await cleanup()
      await expectDoubt(sessionId)
    }
  },
)

mongo('a turn held up after it closed the card does not run the call later', async () => {
  const { wait, sessionId } = await approved()
  const outcome = await turn(wait, {
    expire: async () => setSystemTime(Date.now() + YES_LEASE_MS + 1),
  })

  expect(outcome.timedOut).toBe(true)
  setSystemTime()
  await cleanup()
  await expectDoubt(sessionId)
})

mongo('a server that dies right after it closed the card leaves the yes in doubt', async () => {
  const { wait, sessionId } = await approved()

  // The answer never leaves: `sent` is not called.
  expect((await turn(wait)).timedOut).toBe(false)
  await reconcileApprovalWaits(new Date(Date.now() + 120_000))
  expect(await told(sessionId)).toEqual([])
  await cleanup()
  await expectDoubt(sessionId)
})

mongo('a call the computer asks about again gets a new card and no notice', async () => {
  const { asked, wait, sessionId } = await approved((id) =>
    markOf(id, 'pay_invoice', toolCall.input),
  )

  await turn(wait)
  expect(await resumedApprovalWait(asked)).toBeNull()
  await cleanup()
  expect(await told(sessionId)).toEqual([])
  // Its yes does not let a payment out any more.
  expect((await cardOf(sessionId))?.decision).toBeUndefined()
})

mongo.each([
  [false, 'it is not confirmed whether the operation ran'],
  [true, 'the payment left, but the connection dropped'],
])('a payment in doubt is not made again on its own (it left: %p)', async (left, words) => {
  const { wait, sessionId } = await approved((id) => markOf(id, 'pay_invoice', toolCall.input))
  const who = { userId, sessionId }
  const pay = () =>
    notAsApproved(who, 'pay_invoice', toolCall.input, undefined, async () => 'rejected')

  await turn(wait)
  if (left) expect(await pay()).toEqual({})
  await cleanup()
  await expectDoubt(sessionId, words)
  expect((await pay()).told).toContain('this same payment already left')
  expect(await askedAlready(who, markOf(sessionId, 'pay_invoice', toolCall.input), 'next')).toBe(
    true,
  )
})
