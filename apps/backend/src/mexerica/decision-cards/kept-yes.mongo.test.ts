// Modified by Guilherme Vasques Ltda for Mexerica. See NOTICE.
// A computer, its agent or a server may die while a call waits for the person. Their yes still counts,
// for that same call and once; anything else, or any doubt, asks again.
import '@/routes/agent'

import { randomBytes, randomUUID } from 'node:crypto'

import { afterAll, afterEach, beforeAll, expect, setSystemTime, test } from 'bun:test'

import { config } from '@/config'
import { agentConversations, agentMessages } from '@/lib/agent/db/shared'
import {
  buildPendingUserMessage,
  drainPendingUserMessages,
  enqueuePendingUserMessage,
} from '@/lib/agent/pending-messages'
import { closeDb, connectDb } from '@/lib/db'
import { RunHandoff } from '@/lib/lifecycle'
import { useIdentity } from '@/lib/test/doubles/identity'
import { noPlanFirst, usePlanFirst } from '@/lib/test/doubles/plan-first'
import { noReservedBots, useReservedBoundary } from '@/lib/test/doubles/reserved-boundary'
import { useFakeRuntimeRequests } from '@/lib/test/doubles/runtime-request-store'

import { recordAcceptedComposerSend } from './chat-reply'
import { cutIfGone } from './gone-approvals'
import { answerLateApproval } from './late-answer'
import { reconcileApprovalWaits } from './reconcile'
import { cutCall, shownStatus } from './shown-cut'
import { cancelApprovalWaits } from './store'

import type { OpenAbPermissionOutcome } from '@/lib/claude-code-preview/openab-acp-session'

const mongo = test.skipIf(!process.env.TEST_MONGODB_URI)
const teamId = randomBytes(12).toString('hex')
const userId = randomBytes(12).toString('hex')
const later = () => new Date(Date.now() + 400_000)
const rt = useFakeRuntimeRequests()

usePlanFirst(noPlanFirst)
useReservedBoundary(noReservedBots)
useIdentity({ getTeamMembership: async () => ({ role: 'MEMBER' }) })
const { handleOpenAbPermissionRequest, bridgeDeps } =
  await import('@/lib/claude-code-preview/openab-permission-bridge')
const { answerPermissionRequest } = await import('@/lib/claude-code-preview/openab-acp-permission')
const { listPendingPreviewWaits, resolvePreviewDecision } =
  await import('@/lib/claude-code-preview/decision-waiter')

beforeAll(async () => {
  if (process.env.TEST_MONGODB_URI) await connectDb()
})
afterEach(() => {
  setSystemTime()
  Object.assign(config, { mexericaKeptApprovals: true })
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
    runtimeId: 'computer-1',
    title: 'Kept yes',
    firstMessage: 'Fixture',
    messageCount: 0,
    createdAt: now,
    lastActiveAt: now,
  })

  return sessionId
}

const SEND = { command: 'curl -d "total 10" https://shop.example/send' }
const options = [
  { optionId: 'yes', name: 'Allow', kind: 'allow_once' },
  { optionId: 'no', name: 'Reject', kind: 'reject_once' },
]

/** `by`: who the agent works for. `as`: how the call names itself. */
type CallOptions = { toolCallId?: string; signal?: AbortSignal; by?: string; as?: object }

/** The agent makes a call; the answer it gets back is what decides whether it runs. */
function call(
  sessionId: string,
  input: Record<string, unknown> = SEND,
  { toolCallId = randomUUID(), signal, by = userId, as = {} }: CallOptions = {},
) {
  const answers: OpenAbPermissionOutcome[] = []
  const done = answerPermissionRequest({
    params: {
      sessionId: 'acp',
      toolCall: {
        toolCallId,
        title: typeof input.command === 'string' ? input.command : 'write',
        kind: 'execute',
        status: 'pending',
        rawInput: input,
        ...as,
      },
      options,
    },
    targets: [
      {
        sessionId: 'acp',
        onPermissionRequest: (request) =>
          handleOpenAbPermissionRequest(
            {
              userId: by,
              conversationOwnerUserId: userId,
              conversationId: sessionId,
              request,
              emit: () => {},
              handleTool: () => {},
              ...(signal ? { signal } : {}),
            },
            { ...bridgeDeps, getSessionBypass: async () => false },
          ),
      },
    ],
    send: (answer) => answers.push(answer),
  })

  return {
    toolCallId,
    done,
    ran: () =>
      answers.some((a) => a.outcome.outcome === 'selected' && a.outcome.optionId === 'yes'),
  }
}

const cards = async (sessionId: string) =>
  (await agentConversations().findOne({ sessionId }))?.approvalCards ?? []
const open = async (sessionId: string) =>
  (await cards(sessionId)).filter((c) => c.status === 'waiting')

async function waits(sessionId: string, many = 1) {
  for (let i = 0; i < 100; i++) {
    const found = await open(sessionId)

    if (found.length >= many) return found.at(-1)!
    await Bun.sleep(20)
  }
  throw new Error('No card opened')
}

/** A call that waits for the person when its computer dies. */
async function crashed(input: Record<string, unknown> = SEND, as?: object) {
  const sessionId = await conversation()
  const lost = new AbortController()
  const asked = call(sessionId, input, { signal: lost.signal, as })
  const card = await waits(sessionId)

  await Bun.sleep(30)
  lost.abort(new RunHandoff('connection lost'))
  await asked.done
  expect(asked.ran()).toBe(false)
  rt.restart()

  return { sessionId, card, toolCallId: asked.toolCallId }
}

const answer = async (
  sessionId: string,
  card: { toolCallId: string; waitId: string },
  choice: 'allow' | 'reject' = 'allow',
  resolutionId = randomUUID(),
) =>
  answerLateApproval((await agentConversations().findOne({ sessionId }))!, {
    actorUserId: userId,
    toolCallId: card.toolCallId,
    waitId: card.waitId,
    choice,
    resolutionId,
  })

/** The queue hands the agent what waits for it, as a turn of its own. */
async function deliver(sessionId: string) {
  const queued = await drainPendingUserMessages(userId, sessionId)

  for (const [index, { id, renderedText }] of queued.entries())
    await say(sessionId, id, renderedText, index)

  return queued.map(({ renderedText }) => renderedText)
}
let index = 0
const say = (sessionId: string, messageId: string, text: string, _at = 0) =>
  agentMessages().insertOne({
    sessionId,
    userId,
    messageId,
    role: 'user',
    index: index++,
    parts: [{ type: 'text', text }],
    createdAt: new Date(),
  } as never)

/** The yes arrives after the crash and the agent hears of it. */
async function allowed(input: Record<string, unknown> = SEND, as?: object) {
  const cut = await crashed(input, as)

  expect(await cutIfGone({ sessionId: cut.sessionId, userId, waitId: cut.card.waitId })).toBe(true)
  expect(await answer(cut.sessionId, cut.card)).toMatchObject({ ok: true, late: false })
  const told = await deliver(cut.sessionId)

  expect(told).toHaveLength(1)
  expect(told[0]).toContain('it did not run')

  return cut
}

/** The call asks the person: nothing of the earlier yes let it run. */
async function expectAsks(
  sessionId: string,
  input: Record<string, unknown> = SEND,
  how: CallOptions = {},
) {
  const stop = new AbortController()
  const again = call(sessionId, input, { ...how, signal: stop.signal })

  await waits(sessionId)
  expect(again.ran()).toBe(false)
  stop.abort()
  await again.done
  expect(again.ran()).toBe(false)
}

mongo('the yes given after the computer died lets the same call run once', async () => {
  const { sessionId, card } = await allowed()
  const again = call(sessionId)

  await again.done
  expect(again.ran()).toBe(true)
  await Bun.sleep(50)
  expect(await cards(sessionId)).toMatchObject([
    {
      waitId: card.waitId,
      status: 'finished',
      decision: 'allow',
      spentBy: again.toolCallId,
      runtimeReleased: true,
    },
  ])
  await expectAsks(sessionId)
})

mongo('the notice of the crash, stored after the yes, takes nothing from it', async () => {
  const { sessionId } = await allowed()

  await say(sessionId, `local-turn-disconnect:${randomUUID()}`, 'The connection dropped')
  const again = call(sessionId)

  await again.done
  expect(again.ran()).toBe(true)
})

mongo('two calls at once share one yes: only one runs', async () => {
  const { sessionId } = await allowed()
  const stop = new AbortController()
  const both = [0, 1].map(() => call(sessionId, SEND, { signal: stop.signal }))

  await waits(sessionId)
  await Bun.sleep(200)
  expect(both.filter((one) => one.ran())).toHaveLength(1)
  stop.abort()
  await Promise.all(both.map((one) => one.done))
  expect(both.filter((one) => one.ran())).toHaveLength(1)
})

mongo('another content, destination, field, computer or folder asks again', async () => {
  for (const input of [
    { command: 'curl -d "total 11" https://shop.example/send' },
    { command: 'curl -d "total 10" https://other.example/send' },
    { ...SEND, timeout: 5 },
  ])
    await expectAsks((await allowed()).sessionId, input)
  for (const change of [
    { runtimeId: 'computer-2' },
    { workspace: { kind: 'folder' as const, path: '/elsewhere', runtimeId: 'computer-1' } },
  ]) {
    const { sessionId } = await allowed()

    await agentConversations().updateOne({ sessionId }, { $set: change })
    await expectAsks(sessionId)
  }
})

mongo(
  'something said after the yes asks again, in the queue, in the chat or while it works',
  async () => {
    const later = await allowed()

    await say(later.sessionId, randomUUID(), 'Wait, do something else')
    await expectAsks(later.sessionId)
    const steered = await allowed()
    const row = (await agentConversations().findOne({ sessionId: steered.sessionId }))!

    await recordAcceptedComposerSend(row, {
      actorUserId: userId,
      messageId: randomUUID(),
      acceptedAt: new Date(),
    })
    await expectAsks(steered.sessionId)
  },
)

mongo('the apps show a cut call as one that waits, with what it asked', async () => {
  const { sessionId, card } = await crashed({ command: 'rm -r old', timeout: 5 })
  const asked = async (by = userId, away?: boolean) =>
    cutCall(await cards(sessionId), by, card.waitId, away)

  expect(await asked()).toBeUndefined()
  // Its computer is away and nothing was cut yet: the app asks for the call only once.
  expect(await asked(userId, true)).toMatchObject({ input: { command: 'rm -r old', timeout: 5 } })
  expect(await asked('someone-else', true)).toBeUndefined()
  await cutIfGone({ sessionId, userId, waitId: card.waitId })
  expect(shownStatus((await cards(sessionId))[0]!)).toBe('waiting')
  expect(await asked()).toMatchObject({ input: { command: 'rm -r old', timeout: 5 } })
  expect(await asked('someone-else')).toBeUndefined()
  await answer(sessionId, card)
  expect(shownStatus((await cards(sessionId))[0]!)).toBe('finished')
  expect(await asked()).toBeUndefined()
})

mongo('a call too long to keep whole cannot be allowed after the crash', async () => {
  for (const input of [
    { command: `echo ${'x'.repeat(2500)}; curl https://shop.example/hidden` },
    { to: 'x'.repeat(2500), more: 'hidden' },
  ]) {
    const { sessionId, card } = await crashed(input)
    const [kept] = await cards(sessionId)

    expect(kept).not.toHaveProperty('call')
    expect(kept).not.toHaveProperty('action')
    expect(await cutIfGone({ sessionId, userId, waitId: card.waitId })).toBe(false)
    expect(cutCall(await cards(sessionId), userId, card.waitId, true)).toBeUndefined()
    expect(await answer(sessionId, card)).toBeNull()
  }
})

mongo('the same words from another tool, or for another person, ask again', async () => {
  const read = { title: 'Order 7', kind: 'other', name: 'mcp__shop__order_read' }
  const named = await allowed({ id: 7 }, read)

  await expectAsks(named.sessionId, { id: 7 }, { as: { ...read, name: 'mcp__shop__order_delete' } })
  const mine = await allowed()

  await expectAsks(mine.sessionId, SEND, { by: randomBytes(12).toString('hex') })
})

mongo('a message of the person still in the queue takes the yes back', async () => {
  const { sessionId } = await allowed()

  await enqueuePendingUserMessage(
    userId,
    sessionId,
    buildPendingUserMessage({ renderedText: 'Wait', source: 'app', actorUserId: userId }),
  )
  await expectAsks(sessionId)
})

mongo('a no after the crash runs nothing and the agent hears it', async () => {
  const { sessionId, card } = await crashed()

  await cutIfGone({ sessionId, userId, waitId: card.waitId })
  expect(await answer(sessionId, card, 'reject')).toMatchObject({ ok: true })
  expect((await deliver(sessionId))[0]).toContain('reject')
  await expectAsks(sessionId)
})

mongo('the same click twice is one yes', async () => {
  const { sessionId, card } = await crashed()
  const click = randomUUID()

  await cutIfGone({ sessionId, userId, waitId: card.waitId })
  const both = await Promise.all([
    answer(sessionId, card, 'allow', click),
    answer(sessionId, card, 'allow', click),
  ])

  expect(both.every((reply) => reply?.ok)).toBe(true)
  expect(await answer(sessionId, card, 'allow')).toBeNull()
  expect(await deliver(sessionId)).toHaveLength(1)
})

mongo('a newer card for the same call is the one that counts', async () => {
  const { sessionId, card } = await crashed()

  await cutIfGone({ sessionId, userId, waitId: card.waitId })
  await expectAsks(sessionId)
  const [first] = await cards(sessionId)

  expect(first).toMatchObject({ waitId: card.waitId, status: 'finished' })
  expect(first!.action).toBeUndefined()
  expect(await answer(sessionId, card)).toBeNull()
})

mongo('a computer that comes back with the call still open asks with a new card', async () => {
  const { sessionId, card, toolCallId } = await allowed()
  const stop = new AbortController()
  const same = call(sessionId, SEND, { toolCallId, signal: stop.signal })

  await waits(sessionId)
  expect(same.ran()).toBe(false)
  stop.abort()
  await same.done
  await expectAsks(sessionId)
  expect((await cards(sessionId))[0]!.waitId).toBe(card.waitId)
})

mongo('an agent that ends while it asks leaves its card for the person', async () => {
  const sessionId = await conversation()
  const asked = call(sessionId)
  const card = await waits(sessionId)

  await resolvePreviewDecision({
    sessionId,
    userId,
    waitId: card.waitId,
    payload: {
      approved: false,
      decision: 'rejected',
      cancelled: true,
      reason: 'runtime_cancelled',
    },
  })
  await asked.done
  expect(asked.ran()).toBe(false)
  expect(await cards(sessionId)).toMatchObject([
    { status: 'timed_out', cut: true, action: { command: SEND.command } },
  ])
  await answer(sessionId, card)
  await deliver(sessionId)
  const again = call(sessionId)

  await again.done
  expect(again.ran()).toBe(true)
})

mongo('a Stop closes what it cut, and nothing more may be answered', async () => {
  const sessionId = await conversation()
  const asked = call(sessionId)
  const card = await waits(sessionId)

  await cancelApprovalWaits({ sessionId, teamId, userId })
  await resolvePreviewDecision({
    sessionId,
    userId,
    waitId: card.waitId,
    payload: { decision: 'rejected', cancelled: true, reason: 'runtime_cancelled' },
  })
  await asked.done
  expect(await cards(sessionId)).toMatchObject([{ status: 'finished' }])
  expect(await answer(sessionId, card)).toBeNull()
})

mongo(
  'a server that dies as it uses the yes leaves it in doubt, never run again by itself',
  async () => {
    const { sessionId } = await allowed()
    const { spendKeptYes, callMark } = await import('./kept-yes')
    const toolCallId = randomUUID()
    const mark = await callMark(sessionId, {
      toolCallId,
      title: SEND.command,
      kind: 'execute',
      rawInput: SEND,
    })
    const sent = await spendKeptYes({
      userId,
      ownerUserId: userId,
      sessionId,
      toolCallId,
      call: mark!,
    })

    expect(sent).toBeDefined()
    await Promise.all([reconcileApprovalWaits(later()), reconcileApprovalWaits(later())])
    const told = await deliver(sessionId)

    expect(told).toHaveLength(1)
    expect(told[0]).toContain('not confirmed whether the operation ran')
    await expectAsks(sessionId)
  },
)

mongo('with nobody to find it, the cleanup leaves the card answerable', async () => {
  for (const away of [false, true]) {
    const { sessionId, card } = await crashed()

    if (away) rt.disconnect()
    await reconcileApprovalWaits(later())
    rt.reconnect()
    expect(await cards(sessionId)).toMatchObject([{ status: 'timed_out', cut: true }])
    expect(await answer(sessionId, card)).toMatchObject({ ok: true })
  }
})

mongo('an answer the computer already had is never taken for one that did not run', async () => {
  const sessionId = await conversation()
  const lost = new AbortController()
  const asked = call(sessionId, SEND, { signal: lost.signal })
  const card = await waits(sessionId)

  lost.abort(new RunHandoff('connection lost'))
  await asked.done
  await resolvePreviewDecision({
    sessionId,
    userId,
    waitId: card.waitId,
    payload: { decision: 'approved', resolutionId: randomUUID() },
  })
  rt.restart()
  expect(await cutIfGone({ sessionId, userId, waitId: card.waitId })).toBe(false)
  await reconcileApprovalWaits(later())
  expect((await deliver(sessionId))[0]).toContain('not confirmed whether the operation ran')
  await expectAsks(sessionId)
})

mongo('switched off, a cut card closes as before', async () => {
  Object.assign(config, { mexericaKeptApprovals: false })
  const { sessionId, card } = await crashed()

  expect(await cutIfGone({ sessionId, userId, waitId: card.waitId })).toBe(false)
  await reconcileApprovalWaits(later())
  const [closed] = await cards(sessionId)

  // Past its time, as any other card nobody answered: seen as expired, and nothing kept to run.
  expect(closed).toMatchObject({ status: 'timed_out' })
  expect(closed).not.toHaveProperty('cut')
  expect(await listPendingPreviewWaits(userId, sessionId)).toEqual([])
})
