// Modified by Guilherme Vasques Ltda for Mexerica. See NOTICE.
import { afterAll, beforeAll, expect, test } from 'bun:test'
import { randomUUID } from 'node:crypto'

import { agentConversations, agentMessages } from '@/lib/agent/db/shared'
import { drainPendingUserMessages } from '@/lib/agent/pending-messages'
import { listPendingUserMessages } from '@/lib/agent/pending-queue'
import { closeDb, connectDb } from '@/lib/db'
import { useIdentity } from '@/lib/test/doubles/identity'
import { useFakeRuntimeRequests } from '@/lib/test/doubles/runtime-request-store'

import { closeCardsForAcceptedSend } from './chat-reply'
import { answerLateApproval, sweepLateAnswers } from './late-answer'
import { cancelApprovalWaits } from './store'

import type { InputRequest } from '@/lib/agent/db/pending-decision'
import type { AgentConversation } from '@/lib/agent/db/shared'

const mongoEnabled = Boolean(process.env.TEST_MONGODB_URI)
const teamId = randomUUID()
const userId = 'mep785-owner'
const rt = useFakeRuntimeRequests()
let membership = true

useIdentity({ getTeamMembership: async () => (membership ? ({ role: 'MEMBER' } as never) : null) })

const {
  awaitPreviewDecision,
  listPendingPreviewWaits,
  registerPreviewWait,
  resolvePreviewDecision,
  takePreviewDecision,
} = await import('@/lib/claude-code-preview/decision-waiter')

beforeAll(async () => {
  if (process.env.TEST_MONGODB_URI) await connectDb()
})

afterAll(async () => {
  if (process.env.TEST_MONGODB_URI) {
    await agentMessages().deleteMany({ userId })
    await agentConversations().deleteMany({ teamId })
    await closeDb()
  }
})

async function conversation(inputRequests?: InputRequest[]) {
  const row: AgentConversation = {
    sessionId: randomUUID(),
    teamId,
    userId,
    title: 'Decision cards',
    firstMessage: 'Fixture',
    messageCount: 0,
    createdAt: new Date(),
    lastActiveAt: new Date(),
    inputRequests,
  }

  await agentConversations().insertOne(row)

  return row
}

const load = ({ sessionId }: AgentConversation) => agentConversations().findOne({ sessionId })

function open(row: AgentConversation, actor = userId, chatClosable = true, timeoutMs = 45_000) {
  return registerPreviewWait({
    userId: actor,
    sessionId: row.sessionId,
    kind: 'agent-permission',
    ref: randomUUID(),
    approvalCard: { toolName: chatClosable ? 'local_exec' : 'vault_get', chatClosable },
    timeoutMs,
  })
}

async function clickFromReplica(row: AgentConversation, waitId: string, toolCallId: string) {
  const script = `
    import { connectDb, closeDb } from '@/lib/db'
    import { agentConversations } from '@/lib/agent/db/shared'
    import { answerLateApproval } from '@/mexerica/decision-cards/late-answer'
    const [sessionId, waitId, toolCallId, resolutionId] = process.argv.slice(-4)
    await connectDb()
    try {
      const row = await agentConversations().findOne({ sessionId })
      const outcome = await answerLateApproval(row, {
        actorUserId: row.userId, waitId, toolCallId, resolutionId, choice: 'allow',
      })
      console.log(JSON.stringify(outcome))
    } finally {
      await closeDb()
    }
  `
  const process = Bun.spawn(
    [Bun.argv[0]!, '-e', script, row.sessionId, waitId, toolCallId, randomUUID()],
    { stdout: 'pipe', stderr: 'inherit' },
  )
  const output = await new Response(process.stdout).text()

  expect(await process.exited).toBe(0)

  return JSON.parse(output.trim()) as Awaited<ReturnType<typeof answerLateApproval>>
}

test.skipIf(!mongoEnabled)(
  'the deadline wins in the runtime and a concurrent late click stores one intent',
  async () => {
    const row = await conversation()
    const wait = await open(row, userId, true, 0)
    const { waitId, sessionId } = wait

    expect(await awaitPreviewDecision(wait)).toEqual({ timedOut: true, reason: 'timeout' })
    expect(await listPendingPreviewWaits(userId, sessionId)).toEqual([])
    expect(await resolvePreviewDecision({ ...wait, payload: { decision: 'approved' } })).toBe(false)
    expect(await takePreviewDecision(userId, sessionId, waitId)).toMatchObject({ timedOut: true })

    rt.restart()

    const answer = { waitId, toolCallId: wait.ref!, actorUserId: userId, choice: 'allow' as const }

    membership = false
    const clicks = await Promise.all([
      clickFromReplica(row, waitId, wait.ref!),
      clickFromReplica(row, waitId, wait.ref!),
      answerLateApproval(row, { ...answer, actorUserId: 'someone-else' }),
    ])
    const accepted = clicks.find((reply) => reply !== null)!

    expect(clicks.filter(Boolean)).toHaveLength(1)
    expect(accepted).toMatchObject({ late: true, status: 'answered', delivery: 'pending' })
    expect(
      await answerLateApproval(row, { ...answer, resolutionId: accepted.resolutionId }),
    ).toEqual(accepted)
    expect(await listPendingUserMessages(userId, sessionId)).toEqual([])

    // A retry after losing the runtime and with delivery unavailable recovers the same notice.
    membership = true
    await Promise.all([sweepLateAnswers(), sweepLateAnswers()])
    const queue = await listPendingUserMessages(userId, sessionId)

    expect(queue).toHaveLength(1)
    expect(queue[0]?.renderedText).toContain('The original operation stopped without running.')
    expect((await load(row))?.approvalCards?.[0]?.messageId).toBe(queue[0]?.id)
    await expect(registerPreviewWait(wait)).rejects.toThrow('Approval card has already ended')
    expect(await listPendingPreviewWaits(userId, sessionId)).toEqual([])
    await drainPendingUserMessages(userId, sessionId)
  },
)

const question = (id: string, extra?: Partial<InputRequest>): InputRequest => ({
  id,
  status: 'open',
  category: 'preference',
  question: id,
  askedAt: new Date(Date.now() - 1_000),
  ...extra,
})

test.skipIf(!mongoEnabled)(
  'an admitted message closes eligible questions and only that actor’s eligible approvals',
  async () => {
    const row = await conversation([
      question('q1'),
      question('q2', { category: 'risk_tradeoff' }),
      question('plugin', { mexericaConnect: { service: 'example' } } as never),
      question('settings', { mexericaSettings: { proposalId: 'one' } } as never),
      question('vault', { category: 'credential', secretDestination: 'vault' }),
      question('computer', { category: 'computer' }),
      question('plan', { category: 'approval', planId: 'plan-1' }),
      question('expired', { expiresAt: new Date(Date.now() - 5_000) }),
      question('after', { askedAt: new Date(Date.now() + 10_000) }),
    ])
    const live = await open(row)
    const protectedCard = await open(row, userId, false)
    const otherActor = await open(row, 'other-actor')
    const expired = await open(row, userId, true, 0)

    await awaitPreviewDecision(expired)
    const elsewhere = await conversation([question('unrelated')])
    const send = { actorUserId: userId, messageId: randomUUID(), acceptedAt: new Date() }

    await closeCardsForAcceptedSend(row, send)
    await closeCardsForAcceptedSend(row, { ...send, acceptedAt: new Date(Date.now() + 30_000) })
    const stored = await load(row)

    expect(stored?.closedInputRequests).toEqual(
      ['q1', 'q2'].map((id) => ({
        id,
        question: id,
        outcome: 'answered_in_chat',
        messageId: send.messageId,
      })),
    )
    expect(stored?.inputRequests?.map(({ id }) => id)).toEqual([
      'plugin',
      'settings',
      'vault',
      'computer',
      'plan',
      'expired',
      'after',
    ])
    expect(stored?.approvalCards?.map(({ status }) => status)).toEqual([
      'answered_in_chat',
      'waiting',
      'waiting',
      'answered_in_chat',
    ])
    expect(await takePreviewDecision(userId, row.sessionId, live.waitId)).toMatchObject({
      payload: { decision: 'rejected', messageId: send.messageId },
    })
    expect(await takePreviewDecision(userId, row.sessionId, protectedCard.waitId)).toBeNull()
    expect(
      await takePreviewDecision(otherActor.userId, row.sessionId, otherActor.waitId),
    ).toBeNull()
    expect((await load(elsewhere))?.inputRequests).toHaveLength(1)
  },
)

test.skipIf(!mongoEnabled)(
  'a runtime restart and explicit cancellation cannot synthesize a late approval',
  async () => {
    const row = await conversation()
    const wait = await open(row)

    rt.restart()
    expect(await awaitPreviewDecision(wait)).toEqual({ timedOut: true, reason: 'vanished' })
    expect((await load(row))?.approvalCards?.[0]?.status).toBe('finished')
    await cancelApprovalWaits({ sessionId: row.sessionId, userId, teamId })
    expect(
      await answerLateApproval(row, {
        waitId: wait.waitId,
        toolCallId: wait.ref!,
        actorUserId: userId,
        choice: 'allow',
      }),
    ).toBeNull()
    expect((await load(row))?.approvalCards?.[0]?.status).toBe('finished')
  },
)

test.skipIf(!mongoEnabled)(
  'a click before each deadline remains the winning decision after it passes',
  async () => {
    for (const timeoutMs of [45_000, 120_000]) {
      const row = await conversation()
      const wait = await open(row, userId, true, timeoutMs)

      expect(wait.deadlineAt).toBe(wait.createdAt + timeoutMs)
      expect(await resolvePreviewDecision({ ...wait, payload: { decision: 'approved' } })).toBe(
        true,
      )
      const native = rt.records.get(`${wait.sessionId}:${wait.waitId}`)

      if (native) native.wait.deadlineAt = Date.now() - 1
      expect(await awaitPreviewDecision({ ...wait, timeoutMs: 0 })).toMatchObject({
        timedOut: false,
        decision: { payload: { decision: 'approved' } },
      })
      expect((await load(row))?.approvalCards?.[0]?.status).toBe('finished')
    }
  },
)
