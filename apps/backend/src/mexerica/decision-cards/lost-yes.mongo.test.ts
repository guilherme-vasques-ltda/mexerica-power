// A server may die, or a cleanup may run, at any moment around a yes. The call never runs once the
// cleanup has its card, and the Agent never hears that nothing ran when nobody can say so.
import '@/routes/agent'

import { randomBytes, randomUUID } from 'node:crypto'

import { afterAll, afterEach, beforeAll, expect, setSystemTime, test } from 'bun:test'

import { agentConversations, agentMessages } from '@/lib/agent/db/shared'
import { drainPendingUserMessages } from '@/lib/agent/pending-messages'
import { closeDb, connectDb } from '@/lib/db'
import { useIdentity } from '@/lib/test/doubles/identity'
import { noPlanFirst, usePlanFirst } from '@/lib/test/doubles/plan-first'
import { noReservedBots, useReservedBoundary } from '@/lib/test/doubles/reserved-boundary'
import { useFakeRuntimeRequests } from '@/lib/test/doubles/runtime-request-store'

import { markOf } from '../payment-card/mark'
import { askedAlready } from '../payment-card/repeated'

import { YES_LEASE_MS } from './claimed-yes'
import { answerLateApproval, doubtYes, sweepLateAnswers } from './late-answer'
import { reconcileApprovalWaits } from './reconcile'
import { resumedApprovalWait } from './resumed-wait'
import { cancelApprovalWaits } from './store'

import type { PaymentMark } from '../payment-card/mark'
import type { PreviewDecisionWait } from '@/lib/claude-code-preview/decision-wait-loop'

const mongo = test.skipIf(!process.env.TEST_MONGODB_URI)
const teamId = randomBytes(12).toString('hex')
const userId = randomBytes(12).toString('hex')
const later = () => new Date(Date.now() + 400_000)
const toolCall = { title: 'pay_invoice', input: { to: 'shop', amount: 10 } }

const rt = useFakeRuntimeRequests()

usePlanFirst(noPlanFirst)
useReservedBoundary(noReservedBots)
let directory = true

useIdentity({
  getTeamMembership: async () => {
    if (!directory) throw new Error('Membership lookup unavailable')

    return { role: 'MEMBER' }
  },
})
const {
  awaitPreviewDecision,
  expirePreviewWait,
  readPreviewRequest,
  registerPreviewWait,
  resolvePreviewDecision,
} = await import('@/lib/claude-code-preview/decision-waiter')
const { waitForPreviewDecision } = await import('@/lib/claude-code-preview/decision-wait-loop')
const { settlePreviewDecision } = await import('@/lib/claude-code-preview/decision-waiter')
const { notAsApproved } = await import('../payment-card/approved')
const { awaitDecisionOnce } = await import('@/lib/claude-code-preview/preview-tools/decision-wait')
const { answerPermissionRequest } = await import('@/lib/claude-code-preview/openab-acp-permission')
const { handleOpenAbPermissionRequest } =
  await import('@/lib/claude-code-preview/openab-permission-bridge')

beforeAll(async () => {
  if (process.env.TEST_MONGODB_URI) await connectDb()
})
afterEach(() => {
  setSystemTime()
})
afterAll(async () => {
  if (!process.env.TEST_MONGODB_URI) return
  await agentMessages().deleteMany({ userId })
  await agentConversations().deleteMany({ teamId })
  await closeDb()
})

async function conversation() {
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

  return sessionId
}

const yes = { decision: 'approved', resolutionId: 'click' }

/** A card that waits for the person. */
async function asking(payment?: (sessionId: string) => PaymentMark) {
  const sessionId = await conversation()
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

  return { asked, wait, sessionId }
}

/** A card the person said yes to. */
async function approved(payment?: (sessionId: string) => PaymentMark) {
  const card = await asking(payment)

  expect(await resolvePreviewDecision({ ...card.wait, payload: yes })).toBe(true)

  return card
}

type Hooks = { read?: () => Promise<unknown>; expire?: () => Promise<unknown> }

/** The turn that reads the answer; `after` runs once, right after that step. */
const turn = (wait: PreviewDecisionWait, after: Hooks = {}) =>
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
  await registerPreviewWait({ ...asked, kind: 'agent-permission', timeoutMs: 45_000 })
  await cleanup()
  expect(await told(sessionId)).toEqual([])
  // Its yes does not let a payment out any more.
  expect((await cardOf(sessionId))?.decision).toBeUndefined()
})

mongo('a yes asked again is told, in doubt, when no new card came of it', async () => {
  for (const closed of [true, false]) {
    const { asked, wait, sessionId } = await approved(invoice)

    // Closed by its turn, or still waiting when the computer forgot it.
    if (closed) await turn(wait)
    else rt.records.delete(`${sessionId}:${wait.waitId}`)
    expect(await resumedApprovalWait(asked)).toBeNull()
    // The server dies here, and the next one is asked once more and dies too.
    expect(await resumedApprovalWait(asked)).toBeNull()
    await reconcileApprovalWaits(new Date(Date.now() + 120_000))
    expect(await told(sessionId)).toEqual([])
    await cleanup()
    await expectDoubt(sessionId)
    expect((await payAgain(sessionId)).told).toContain('this same payment already left')
  }
})

mongo('a card no one answered closes, whatever another call was allowed', async () => {
  const { asked, wait, sessionId } = await approved()

  await turn(wait)
  await resumedApprovalWait(asked)
  const other = { ...asked, ref: randomUUID(), kind: 'agent-permission' as const }
  const unanswered = await registerPreviewWait({ ...other, timeoutMs: 45_000 })

  rt.records.delete(`${sessionId}:${unanswered.waitId}`)
  expect(await turn(unanswered)).toEqual({ timedOut: true, reason: 'vanished' })
  await cleanup()
  expect((await agentConversations().findOne({ sessionId }))?.approvalCards?.[1]?.status).toBe(
    'finished',
  )
  // Nor does that card stand for the one that never came.
  await expectDoubt(sessionId)
})

mongo('a late yes to an expired payment pays nothing: a new card shows it first', async () => {
  const { asked, wait, sessionId } = await approved(invoice)

  await turn(wait)
  await resumedApprovalWait(asked)
  const again = await registerPreviewWait({ ...asked, kind: 'agent-permission', timeoutMs: 45_000 })

  rt.records.delete(`${sessionId}:${again.waitId}`)
  await cleanup()
  const row = (await agentConversations().findOne({ sessionId }))!
  const late = { actorUserId: userId, toolCallId: again.ref!, waitId: again.waitId }

  expect(await answerLateApproval(row, { ...late, choice: 'allow' })).toMatchObject({ late: true })
  const notices = await told(sessionId)

  expect(notices).toHaveLength(1)
  expect(notices[0]).toContain('request fresh approval')
  const shown: unknown[] = []
  const sent: unknown[] = []
  const input = { to: 'shop', amount: 10, currency: 'BRL' }
  const asking = handleOpenAbPermissionRequest(
    {
      userId,
      conversationId: sessionId,
      request: {
        sessionId: 'acp',
        toolCall: { toolCallId: randomUUID(), title: 'mcp__shop__pay_invoice', rawInput: input },
        options: [{ optionId: 'yes', name: 'Allow', kind: 'allow_once' }],
      },
      emit: (part) => shown.push(part),
      handleTool: () => {},
    },
    {
      getSessionBypass: async () => false,
      registerWait: registerPreviewWait,
      awaitDecision: (args) => awaitPreviewDecision({ ...args, pollMs: 1 }),
      hasPendingMessages: async () => false,
      skybergaChat: async () => null,
    },
  ).then((answer) => sent.push(answer))

  await Bun.sleep(300)
  // Nothing leaves before the person sees what it pays, and to whom.
  expect(sent).toEqual([])
  const card = JSON.stringify(shown)

  expect(card).toContain('tool-approval-request')
  expect(card).toContain('"payment"')
  expect(card).toMatch(/10/u)
  expect(card).toContain('shop')
  const open = [...rt.records.values()].find(({ wait: one }) => one.sessionId === sessionId)!.wait

  await resolvePreviewDecision({ ...open, payload: { decision: 'rejected' } })
  await asking
  expect(JSON.stringify(sent)).not.toContain('"yes"')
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

const invoice = (id: string) => markOf(id, 'pay_invoice', toolCall.input)
const payAgain = (sessionId: string) =>
  notAsApproved(
    { userId, sessionId },
    'pay_invoice',
    toolCall.input,
    undefined,
    async () => 'rejected',
  )

mongo('a payment in doubt still asks in the turns that come after', async () => {
  const { wait, sessionId } = await approved(invoice)

  await turn(wait)
  await cleanup()
  await agentConversations().updateOne(
    { sessionId },
    {
      $set: {
        mexericaLastTurn: {
          ended: 'normal',
          startedAt: new Date(),
          at: new Date(Date.now() + 1_000),
        } as never,
      },
    },
  )
  expect((await payAgain(sessionId)).told).toContain('this same payment already left')
})

mongo('a payment that leaves while the cleanup looks at its card keeps when it left', async () => {
  const { wait, sessionId } = await approved(invoice)

  await turn(wait)
  const seen = (await cardOf(sessionId))!

  expect(await payAgain(sessionId)).toEqual({})
  const left = (await cardOf(sessionId))?.payment?.usedAt

  await doubtYes(sessionId, seen)
  expect(await cardOf(sessionId)).toMatchObject({
    status: 'finished',
    decision: 'allow',
    payment: { usedAt: left },
  })
  expect(await told(sessionId)).toEqual([])
})

mongo('a yes heard while the cleanup looks at its card is not in doubt', async () => {
  const { wait, sessionId } = await approved()
  const outcome = await turn(wait)
  const seen = (await cardOf(sessionId))!

  if (!outcome.timedOut) outcome.sent?.()
  await Bun.sleep(1_200)
  await doubtYes(sessionId, seen)
  expect(await cardOf(sessionId)).toMatchObject({ status: 'finished', runtimeReleased: true })
  expect(await told(sessionId)).toEqual([])
})

mongo('a call that came back with its result is not in doubt, marked or not', async () => {
  const { asked, wait, sessionId } = await approved()

  await turn(wait)
  await agentMessages().insertOne({
    sessionId,
    userId,
    messageId: randomUUID(),
    index: 1,
    role: 'assistant',
    createdAt: new Date(),
    parts: [{ type: 'tool', toolCallId: asked.ref, toolName: 'pay', state: 'output-available' }],
  } as never)
  await cleanup()
  expect(await cardOf(sessionId)).toMatchObject({ status: 'finished', runtimeReleased: true })
  expect(await told(sessionId)).toEqual([])
})

const ordinary = {
  'the computer asks': async (sessionId: string) => {
    const sent: unknown[] = []
    const click = (async () => {
      let open: { waitId: string } | undefined

      while (!open) {
        await Bun.sleep(1)
        open = [...rt.records.values()].find(({ wait }) => wait.sessionId === sessionId)?.wait
      }
      await resolvePreviewDecision({
        userId,
        sessionId,
        waitId: open.waitId,
        payload: { decision: 'approved' },
      })
    })()

    await answerPermissionRequest({
      params: {
        sessionId: 'acp',
        toolCall: { toolCallId: randomUUID(), title: 'mcp__shop__pay_invoice', rawInput: {} },
        options: [{ optionId: 'yes', name: 'Allow', kind: 'allow_once' }],
      },
      targets: [
        {
          sessionId: 'acp',
          onPermissionRequest: (request) =>
            handleOpenAbPermissionRequest(
              {
                userId,
                conversationId: sessionId,
                request,
                emit: () => {},
                handleTool: () => {},
              },
              {
                getSessionBypass: async () => false,
                registerWait: registerPreviewWait,
                awaitDecision: (args) => awaitPreviewDecision({ ...args, pollMs: 1 }),
                hasPendingMessages: async () => false,
                skybergaChat: async () => null,
              },
            ),
        },
      ],
      send: (result) => sent.push(result),
    })
    await click
    expect(sent).toEqual([{ outcome: { outcome: 'selected', optionId: 'yes' } }])
  },
  'this server asks': async (sessionId: string) => {
    const wait = await registerPreviewWait({
      userId,
      sessionId,
      kind: 'authorization-rule',
      toolCall,
      approvalCard: { toolName: 'pay', chatClosable: false },
      timeoutMs: 45_000,
    })

    await resolvePreviewDecision({ ...wait, payload: { decision: 'approved' } })
    expect((await awaitDecisionOnce(wait)).status).toBe('decided')
  },
}

mongo.each(Object.entries(ordinary))(
  'an ordinary yes is never in doubt later: %s',
  async (_who, answer) => {
    const sessionId = await conversation()

    await answer(sessionId)
    await Bun.sleep(1_200)
    await cleanup()
    expect(await cardOf(sessionId)).toMatchObject({ status: 'finished', runtimeReleased: true })
    expect(await told(sessionId)).toEqual([])
  },
)

mongo('a yes the computer forgot with its turn is still told, in doubt', async () => {
  for (const end of [
    'no turn',
    'a turn that lost its line',
    'a turn that finds nothing',
  ] as const) {
    const { wait, sessionId } = await approved()

    if (end === 'a turn that lost its line')
      await waitForPreviewDecision(
        { ...wait, signal: AbortSignal.abort() },
        { read: readPreviewRequest, settle: settlePreviewDecision, expire: expirePreviewWait },
      )
    rt.records.delete(`${sessionId}:${wait.waitId}`)
    if (end === 'a turn that finds nothing')
      expect(await turn(wait)).toEqual({ timedOut: true, reason: 'vanished' })
    await cleanup()
    await expectDoubt(sessionId)
  }
})

mongo('a yes its computer took while the turn ended counts only if the turn took it', async () => {
  for (const end of ['lost its line', 'found nothing', 'was stopped', 'took it'] as const) {
    const { wait, sessionId } = await asking()
    const reply = rt.hold('resolve')
    const click = resolvePreviewDecision({ ...wait, payload: yes })

    await reply.taken
    if (end === 'was stopped') await cancelApprovalWaits({ sessionId, userId, teamId })
    if (end === 'found nothing') rt.records.delete(`${sessionId}:${wait.waitId}`)
    const signal = end === 'lost its line' ? AbortSignal.abort() : undefined
    const outcome = await turn({ ...wait, signal })

    expect(outcome.timedOut).toBe(end !== 'took it')
    reply.release()
    // The person hears that the request ended, instead of a yes nobody would carry out.
    expect(await click).toBe(end === 'took it')
    await cleanup()
    if (end === 'took it') await expectDoubt(sessionId)
    else {
      expect((await cardOf(sessionId))?.decision).toBeUndefined()
      expect(await told(sessionId)).toEqual([])
    }
  }
})

mongo(
  'a card that asks again what was allowed expires in sight, and still takes an answer',
  async () => {
    for (const end of [
      'the computer is away',
      'the computer forgot it',
      'its turn finds nothing',
      'its turn lost its line',
      'the person stopped it',
    ] as const) {
      const { asked, wait, sessionId } = await approved()

      await turn(wait)
      expect(await resumedApprovalWait(asked)).toBeNull()
      const again = await registerPreviewWait({
        ...asked,
        kind: 'agent-permission',
        timeoutMs: 45_000,
      })

      if (end === 'the computer is away') rt.disconnect()
      else if (end !== 'its turn lost its line') rt.records.delete(`${sessionId}:${again.waitId}`)
      if (end === 'its turn finds nothing')
        expect(await turn(again)).toEqual({ timedOut: true, reason: 'timeout' })
      if (end === 'its turn lost its line') await turn({ ...again, signal: AbortSignal.abort() })
      if (end === 'the person stopped it') await cancelApprovalWaits({ sessionId, userId, teamId })
      await cleanup()
      rt.reconnect()
      const row = (await agentConversations().findOne({ sessionId }))!
      const answer = await answerLateApproval(row, {
        actorUserId: userId,
        toolCallId: again.ref!,
        waitId: again.waitId,
        choice: 'allow',
      })

      expect(row.approvalCards?.[1]?.status).toBe(
        end === 'the person stopped it' ? 'finished' : 'timed_out',
      )
      expect(answer?.status).toBe(end === 'the person stopped it' ? undefined : 'answered')
    }
  },
)

mongo('a yes to a turn the person then stopped is not told', async () => {
  const { wait, sessionId } = await approved()

  await cancelApprovalWaits({ sessionId, userId, teamId })
  // Nor does it run: a turn that still reads the yes finds the card closed.
  expect((await turn(wait)).timedOut).toBe(true)
  rt.records.delete(`${sessionId}:${wait.waitId}`)
  await cleanup()
  expect(await cardOf(sessionId)).toMatchObject({ status: 'finished' })
  expect(await told(sessionId)).toEqual([])
})

mongo('a server that dies before it gives the notice leaves it to the next one', async () => {
  const { wait, sessionId } = await approved()

  await turn(wait)
  directory = false
  await cleanup()
  directory = true
  expect(await told(sessionId)).toEqual([])
  await Promise.all([sweepLateAnswers(), sweepLateAnswers()])
  await expectDoubt(sessionId)
})

mongo('only the answer that was taken marks the card', async () => {
  const sessionId = await conversation()
  const ask = (timeoutMs: number) =>
    registerPreviewWait({
      userId,
      sessionId,
      kind: 'agent-permission',
      ref: randomUUID(),
      toolCall,
      approvalCard: { toolName: 'pay', chatClosable: false },
      timeoutMs,
    })
  const [refused, late] = [await ask(45_000), await ask(0)]

  await resolvePreviewDecision({ ...refused, payload: { decision: 'rejected' } })
  expect(await resolvePreviewDecision({ ...refused, payload: yes })).toBe(false)
  expect(await resolvePreviewDecision({ ...late, payload: yes })).toBe(false)
  const both = await ask(45_000)
  const clicks = ['first', 'second'].map((resolutionId) =>
    resolvePreviewDecision({ ...both, payload: { ...yes, resolutionId } }),
  )
  const taken = (await Promise.all(clicks)).indexOf(true)
  const cards = (await agentConversations().findOne({ sessionId }))?.approvalCards

  expect(cards?.map(({ yesAt }) => Boolean(yesAt))).toEqual([false, false, true])
  expect(cards?.[2]?.resolutionId).toBe(['first', 'second'][taken])
  await cleanup()
  expect(await told(sessionId)).toHaveLength(1)
})
