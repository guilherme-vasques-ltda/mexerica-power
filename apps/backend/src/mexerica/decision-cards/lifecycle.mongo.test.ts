// Modified by Guilherme Vasques Ltda for Mexerica. See NOTICE.
import '@/routes/agent'

import { afterAll, beforeAll, expect, test } from 'bun:test'
import { randomBytes, randomUUID } from 'node:crypto'
import { Hono } from 'hono'

import { agentConversations, agentMessages } from '@/lib/agent/db/shared'
import { drainPendingUserMessages, enqueuePendingUserMessage } from '@/lib/agent/pending-messages'
import { listPendingUserMessages } from '@/lib/agent/pending-queue'
import { startQueuedTurn } from '@/lib/agent/queued-turn'
import { installTurnRunner, resetTurnRunner } from '@/lib/agent/turn-runner'
import { keepUndelivered } from '@/lib/agent/undelivered-send'
import { closeDb, connectDb } from '@/lib/db'
import { errorHandler } from '@/lib/errors'
import { useClaudeCodePreviewRuntime } from '@/lib/test/doubles/claude-code-preview-runtime'
import { useIdentity } from '@/lib/test/doubles/identity'
import { useFakeRuntimeRequests } from '@/lib/test/doubles/runtime-request-store'
import { useSessionExecutionState } from '@/lib/test/doubles/session-execution-state'

import { serializeConversationForViewer } from '@/routes/agent/conversation-view'

import { askedAction } from './asked'
import { closeCardsForAcceptedSend } from './chat-reply'
import { answerLateApproval, sweepLateAnswers } from './late-answer'
import { reconcileApprovalWaits } from './reconcile'
import { setApprovalAside } from './set-aside'
import { APPROVAL_RETENTION_MS, cancelApprovalWaits, pruneClosedApprovalCards } from './store'

import type { InputRequest } from '@/lib/agent/db/pending-decision'
import type { AgentConversation } from '@/lib/agent/db/shared'

const mongoEnabled = Boolean(process.env.TEST_MONGODB_URI)
const teamId = randomBytes(12).toString('hex')
const userId = randomBytes(12).toString('hex')
const rt = useFakeRuntimeRequests()
let membership: boolean | 'unavailable' = true

useIdentity({
  getTeamMembership: async () => {
    if (membership === 'unavailable') throw new Error('Membership lookup unavailable')

    return membership ? { role: 'MEMBER' } : null
  },
  authenticateToken: async () => ({ user: { id: userId }, sessionId: 'signed-in-app' }),
})
useClaudeCodePreviewRuntime({
  resolveConversationChatRuntime: async () => ({ runtime: 'claude-code', endpoint: null }),
})
useSessionExecutionState({
  conversationExecutionState: async () => ({
    schemaVersion: 2,
    state: 'active',
    actions: { send: false, reply: true },
  }),
})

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
    expect(await takePreviewDecision(userId, sessionId, waitId)).toBeNull()
    expect(rt.records.has(`${sessionId}:${waitId}`)).toBe(false)

    rt.restart()

    const answer = { waitId, toolCallId: wait.ref!, actorUserId: userId, choice: 'allow' as const }

    const clicks = await Promise.all([
      clickFromReplica(row, waitId, wait.ref!),
      clickFromReplica(row, waitId, wait.ref!),
      answerLateApproval(row, { ...answer, actorUserId: 'someone-else' }),
    ])
    const accepted = clicks.find((reply) => reply !== null)!

    expect(clicks.filter(Boolean)).toHaveLength(1)
    expect(accepted).toMatchObject({ late: true, status: 'answered', delivery: 'failed' })
    expect(
      await answerLateApproval(row, { ...answer, resolutionId: accepted.resolutionId }),
    ).toEqual(accepted)
    expect(await listPendingUserMessages(userId, sessionId)).toEqual([])
    await expect(registerPreviewWait(wait)).rejects.toThrow('Approval card has already ended')
    expect(await listPendingPreviewWaits(userId, sessionId)).toEqual([])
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
  'Android runtime-reply queues its user text and closes eligible cards once',
  async () => {
    const { agent } = await import('@/routes/agent/router')
    const app = new Hono().route('/agent', agent).onError(errorHandler)
    const row = await conversation([question('android-question')])
    const active = await open(row)
    const vault = await open(row, userId, false)
    const message = {
      id: 'android-text-1',
      role: 'user',
      parts: [
        { type: 'text', text: 'Yes, please use the revised plan.' },
        { type: 'file', mediaType: 'image/png', url: 'https://example.test/attachment.png' },
      ],
    }
    const post = (streamId: string, extra = {}) =>
      app.request('/agent/chat', {
        method: 'POST',
        headers: { authorization: 'Bearer test-token', 'content-type': 'application/json' },
        body: JSON.stringify({
          id: row.sessionId,
          teamId,
          streamId,
          resumeReason: 'runtime-reply',
          messages: [message],
          clientCapabilities: { serverQueue: true },
          ...extra,
        }),
      })

    await agentConversations().updateOne(
      { sessionId: row.sessionId },
      {
        $set: {
          claudeCodePreview: {
            openabSessionId: row.sessionId,
            runtimeUrl: 'wss://runtime.test/acp',
          },
        },
      },
    )
    try {
      const invalid = await post('invalid-runtime-reply', { decisionReplyTo: 'android-question' })

      expect(invalid.status).toBe(400)
      expect(await listPendingUserMessages(userId, row.sessionId)).toEqual([])
      expect((await load(row))?.approvalCards?.[0]?.status).toBe('waiting')

      const response = await post('android-stream')

      expect(response.status).toBe(202)
      expect(await awaitPreviewDecision(active)).toMatchObject({
        timedOut: false,
        decision: { payload: { decision: 'rejected', messageId: message.id } },
      })
      expect(await takePreviewDecision(userId, row.sessionId, vault.waitId)).toBeNull()
      expect((await load(row))?.approvalCards).toMatchObject([
        { status: 'answered_in_chat', messageId: message.id },
        { status: 'waiting' },
      ])
      expect((await load(row))?.closedInputRequests).toMatchObject([
        { id: 'android-question', outcome: 'answered_in_chat', messageId: message.id },
      ])
      await agentConversations().updateOne(
        { sessionId: row.sessionId },
        { $push: { inputRequests: question('new-question', { askedAt: new Date() }) } },
      )
      expect((await post('android-retry')).status).toBe(202)
      expect((await load(row))?.inputRequests?.map(({ id }) => id)).toEqual(['new-question'])
      expect(await listPendingUserMessages(userId, row.sessionId)).toMatchObject([
        { id: message.id, chat: { composer: true, message } },
      ])
    } finally {
      await drainPendingUserMessages(userId, row.sessionId)
    }
  },
)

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
      expect(rt.records.has(`${wait.sessionId}:${wait.waitId}`)).toBe(false)
    }
  },
)

test.skipIf(!mongoEnabled)(
  'a teammate’s message leaves owner approvals and risk questions open',
  async () => {
    const row = await conversation([
      question('approval', { category: 'approval' }),
      question('risk', { category: 'risk_tradeoff' }),
      question('preference'),
    ])
    const send = { messageId: randomUUID(), acceptedAt: new Date() }

    await closeCardsForAcceptedSend(row, { ...send, actorUserId: 'teammate' })
    expect((await load(row))?.inputRequests?.map(({ id }) => id)).toEqual(['approval', 'risk'])
    expect((await load(row))?.closedInputRequests).toMatchObject([{ id: 'preference' }])

    await closeCardsForAcceptedSend(row, { ...send, messageId: randomUUID(), actorUserId: userId })
    expect((await load(row))?.inputRequests).toEqual([])
    expect((await load(row))?.closedInputRequests?.map(({ id }) => id)).toEqual([
      'preference',
      'approval',
      'risk',
    ])
  },
)

test.skipIf(!mongoEnabled)(
  'reconciliation distinguishes vanished, offline, and timed-out waits',
  async () => {
    const row = await conversation()
    const vanished = await open(row, userId, true, 0)

    rt.records.delete(`${row.sessionId}:${vanished.waitId}`)
    const live = await open(row, userId, false, 0)
    const current = await open(row)
    const now = new Date(Date.now() + 61_000)

    await reconcileApprovalWaits(now)
    expect((await load(row))?.approvalCards).toMatchObject([
      { status: 'finished', runtimeReleased: true },
      { status: 'timed_out', runtimeReleased: true },
      { status: 'waiting' },
    ])
    expect(rt.records.has(`${row.sessionId}:${live.waitId}`)).toBe(false)
    expect(await awaitPreviewDecision(live)).toEqual({ timedOut: true, reason: 'timeout' })

    rt.disconnect()
    await reconcileApprovalWaits(new Date(now.getTime() + 120_000))
    expect(
      (await load(row))?.approvalCards?.find(({ waitId }) => waitId === current.waitId),
    ).toMatchObject({ status: 'finished' })

    await pruneClosedApprovalCards(new Date(now.getTime() + APPROVAL_RETENTION_MS + 1))
    expect(
      (await load(row))?.approvalCards?.find(({ waitId }) => waitId === live.waitId),
    ).toMatchObject({ status: 'finished' })
  },
)

test.skipIf(!mongoEnabled)(
  'a yes the server never passed on is not shown as allowed, and the Agent is told once',
  async () => {
    const row = await conversation()
    const lost = await open(row, userId, false)
    const refused = await open(row, userId, false)
    const now = new Date(Date.now() + 120_000)

    await resolvePreviewDecision({
      ...lost,
      payload: { decision: 'approved', resolutionId: 'the-click' },
    })
    await resolvePreviewDecision({ ...refused, payload: { decision: 'rejected' } })
    // The server that took the answers is gone: no one waits on them any more.
    await Promise.all([reconcileApprovalWaits(now), reconcileApprovalWaits(now)])
    await reconcileApprovalWaits(now)

    expect((await load(row))?.approvalCards).toMatchObject([
      { status: 'answered', decision: 'allow', resolutionId: 'the-click', runtimeReleased: true },
      { status: 'finished', decision: 'reject', runtimeReleased: true },
    ])
    const queue = await drainPendingUserMessages(userId, row.sessionId)

    expect(queue).toHaveLength(1)
    expect(queue[0]?.renderedText).toContain('The original operation stopped without running.')
  },
)

async function acceptAfterTimeout(row: AgentConversation) {
  const wait = await open(row, userId, true, 0)

  await awaitPreviewDecision(wait)

  return answerLateApproval(row, {
    waitId: wait.waitId,
    toolCallId: wait.ref!,
    actorUserId: userId,
    choice: 'allow',
  })
}

test.skipIf(!mongoEnabled)(
  'a pending late answer is recovered once, and a queue refusal ends delivery',
  async () => {
    const row = await conversation()

    try {
      membership = 'unavailable'
      expect(await acceptAfterTimeout(row)).toMatchObject({ late: true, delivery: 'pending' })
      membership = true
      await Promise.all([sweepLateAnswers(), sweepLateAnswers()])
      const queue = await listPendingUserMessages(userId, row.sessionId)

      expect(queue).toHaveLength(1)
      expect(queue[0]?.renderedText).toContain('The original operation stopped without running.')
      expect((await load(row))?.approvalCards?.[0]?.messageId).toBe(queue[0]?.id)
      await drainPendingUserMessages(userId, row.sessionId)
      await keepUndelivered(
        { userId, teamId, targetSessionId: row.sessionId },
        queue[0]!,
        'was refused',
      )
      await sweepLateAnswers()
      expect((await load(row))?.approvalCards?.[0]?.delivery).toBe('failed')
      expect(await listPendingUserMessages(userId, row.sessionId)).toEqual([])
    } finally {
      membership = true
      await drainPendingUserMessages(userId, row.sessionId)
    }
  },
)

test.skipIf(!mongoEnabled)(
  'an answer already given up does not run from a copy a sweep queued meanwhile',
  async () => {
    const row = await conversation()
    let launched = 0

    installTurnRunner({
      claimAgentRunForSession: async () => () => {},
      hasActiveAgentRunForSession: async () => false,
      launchQueuedChatTurn: async () => {
        launched += 1
      },
    } as unknown as Parameters<typeof installTurnRunner>[0])
    try {
      await acceptAfterTimeout(row)
      const [notice] = await listPendingUserMessages(userId, row.sessionId)

      await keepUndelivered({ userId, teamId, targetSessionId: row.sessionId }, notice!, 'refused')
      await enqueuePendingUserMessage(userId, row.sessionId, notice!)
      await startQueuedTurn(userId, row.sessionId)
      expect(launched).toBe(0)
      expect(await listPendingUserMessages(userId, row.sessionId)).toEqual([])
      expect((await load(row))?.approvalCards?.[0]?.delivery).toBe('failed')
    } finally {
      resetTurnRunner()
      await drainPendingUserMessages(userId, row.sessionId)
    }
  },
)

test.skipIf(!mongoEnabled)(
  'revoked membership ends a pending late answer on the next sweep',
  async () => {
    const row = await conversation()

    try {
      membership = 'unavailable'
      expect(await acceptAfterTimeout(row)).toMatchObject({ delivery: 'pending' })
      membership = false
      await sweepLateAnswers()
      expect((await load(row))?.approvalCards?.[0]?.delivery).toBe('failed')
      membership = true
      await sweepLateAnswers()
      expect(await listPendingUserMessages(userId, row.sessionId)).toEqual([])
    } finally {
      membership = true
    }
  },
)

async function openAsking(row: AgentConversation, timeoutMs = 45_000) {
  const wait = await registerPreviewWait({
    userId,
    sessionId: row.sessionId,
    kind: 'agent-permission',
    ref: randomUUID(),
    toolCall: {
      title: 'Bash',
      input: {
        description: 'Delete 3 folders in Projects',
        command: `API_KEY=sk-ant-api03-${'a'.repeat(95)} rm -rf a b c`,
      },
    },
    approvalCard: { toolName: 'OpenAB tool', chatClosable: false },
    timeoutMs,
  })
  const conversationNow = (await load(row))!

  return { wait, card: conversationNow.approvalCards!.find((one) => one.waitId === wait.waitId)! }
}

const viewed = async (row: AgentConversation, id: string) =>
  serializeConversationForViewer(
    (await load(row)) as never,
    { id, teamRole: 'MEMBER' } as never,
    new Map(),
    null,
    null,
  ).approvalCards?.[0] as Record<string, any> | undefined

test.skipIf(!mongoEnabled)(
  'an expired request still says what it asked, masked, only to the person it waited for',
  async () => {
    const row = await conversation()
    const { wait, card } = await openAsking(row, 0)

    // While it waits, the runtime alone holds the call.
    expect(card.action).toBeUndefined()
    await awaitPreviewDecision(wait)
    const mine = await viewed(row, userId)

    expect(mine).toMatchObject({
      status: 'timed_out',
      askAgain: true,
      action: { description: 'Delete 3 folders in Projects' },
    })
    expect(mine?.action.command).toContain('rm -rf a b c')
    expect(JSON.stringify(await load(row))).not.toContain('sk-ant-api03')
    await agentConversations().updateOne(
      { sessionId: row.sessionId },
      { $set: { 'approvalCards.0.actorUserId': 'someone-else' } },
    )
    const theirs = await viewed(row, userId)

    expect(theirs?.action).toBeUndefined()
    expect(theirs?.askAgain).toBeUndefined()
  },
)

test.skipIf(!mongoEnabled)(
  'dismissing closes only an expired card and drops its text',
  async () => {
    const row = await conversation()
    const live = await openAsking(row)

    expect(await setApprovalAside(row, live.card, 'dismiss')).toBeNull()
    expect((await load(row))?.approvalCards?.[0]?.status).toBe('waiting')
    expect(await resolvePreviewDecision({ ...live.wait, payload: { decision: 'approved' } })).toBe(
      true,
    )
    await awaitPreviewDecision(live.wait)
    const expired = await openAsking(row, 0)

    await awaitPreviewDecision(expired.wait)
    expect(await setApprovalAside(row, expired.card, 'dismiss')).toMatchObject({ ok: true })
    for (const card of (await load(row))!.approvalCards!) {
      expect(card.status).toBe('finished')
      expect(card.action).toBeUndefined()
    }
    expect(await listPendingUserMessages(userId, row.sessionId)).toEqual([])
  },
)

test.skipIf(!mongoEnabled)(
  'asking again never allows the request, whether it still waits or has expired',
  async () => {
    for (const timeoutMs of [45_000, 0]) {
      const row = await conversation()
      const { wait } = await openAsking(row, timeoutMs)

      if (timeoutMs === 0) await awaitPreviewDecision(wait)
      const card = (await load(row))!.approvalCards![0]!

      try {
        expect(await setApprovalAside(row, card, 'again')).toMatchObject({ ok: true, late: true })
        expect(await resolvePreviewDecision({ ...wait, payload: { decision: 'approved' } })).toBe(
          false,
        )
        if (timeoutMs) expect((await awaitPreviewDecision(wait)).timedOut).toBe(true)
        const [message] = await listPendingUserMessages(userId, row.sessionId)

        expect(message?.renderedText).toContain('They allowed nothing')
        expect(message?.renderedText).not.toContain(': allow')
        const stored = (await load(row))!.approvalCards![0]!

        expect(stored).toMatchObject({ status: 'answered', decision: 'again' })
        expect(stored.action).toBeUndefined()
      } finally {
        await drainPendingUserMessages(userId, row.sessionId)
      }
    }
  },
)

test.skipIf(!mongoEnabled)('an approval already given is not undone by asking again', async () => {
  const row = await conversation()
  const { wait, card } = await openAsking(row)

  expect(await resolvePreviewDecision({ ...wait, payload: { decision: 'approved' } })).toBe(true)
  expect(await setApprovalAside(row, card, 'again')).toBeNull()
  expect(await awaitPreviewDecision(wait)).toMatchObject({
    decision: { payload: { decision: 'approved' } },
  })
  expect(await listPendingUserMessages(userId, row.sessionId)).toEqual([])
})

test('a key inside JSON text is masked, and a command keeps the rest of its input', async () => {
  const field = ['pass', 'word'].join('')
  const body = JSON.stringify({ [field]: 'hunter2-Correct-Horse' })
  const nested = await askedAction({ title: 'http_request', input: { body } })

  expect(nested?.input).not.toContain('hunter2')
  expect(await askedAction({ title: 'Bash', input: { command: 'ls', cwd: '/srv' } })).toEqual({
    title: 'Bash',
    command: 'ls',
    input: '{"cwd":"/srv"}',
  })
})

test('a value given beside a flag is masked, and the rest of the command stays', async () => {
  const value = 'made-up-value'
  const shown = async (command: string) =>
    (await askedAction({ title: 'Bash', input: { command } }))?.command

  expect(await shown(`mysql -u root -p${value} shop -e "select 1"`)).toBe(
    'mysql -u root -p[REDACTED] shop -e "select 1"',
  )
  expect(await shown(`mysqldump -p'${value} two' shop`)).toBe('mysqldump -p[REDACTED] shop')
  expect(await shown(`sshpass -p ${value} ssh host`)).toBe('sshpass -p [REDACTED] ssh host')
  for (const flag of ['-u ', '--user ', '--user=', "-u '"])
    expect(await shown(`curl -s ${flag}ana:${value} https://a.example`)).not.toContain(value)
  for (const quote of ["'", '"'])
    expect(await shown(`curl -u ${quote}ana:${value} two${quote} https://a.example`)).toBe(
      `curl -u ${quote}ana:[REDACTED]${quote} https://a.example`,
    )
  expect(await shown('mkdir -p build && curl https://a.example:8080')).toBe(
    'mkdir -p build && curl https://a.example:8080',
  )
})
