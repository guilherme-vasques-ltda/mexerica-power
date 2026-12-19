// Modified by Guilherme Vasques Ltda for Mexerica. See NOTICE.
// #3753: who may withdraw or correct a question, against a real MongoDB.
// Runs when TEST_MONGODB_URI is set, with MONGODB_URI pointing at the same server.
import { randomUUID } from 'node:crypto'

import { afterAll, beforeAll, describe, expect, test } from 'bun:test'

import { closeDb, connectDb, db } from '@/lib/db'
import { withDistributedSlackCardLock } from '@/mexerica/slack-decision-lock'
import { enqueueSlackDecisionReconcileRetry } from '@/mexerica/slack-decision-retry-store'

import { markDesktopTakenOver } from './desktop-takeover'
import {
  findInputRequest,
  markInputRequestSlackPublishPending,
  resolveInputRequestRecord,
  resolvePlanInputRequests,
  updateInputRequest,
  withdrawExpiredInputRequests,
  withdrawInputRequest,
} from './pending-decision'
import { agentConversations } from './shared'

describe.skipIf(!process.env.TEST_MONGODB_URI)('withdrawing a question on a real database', () => {
  beforeAll(async () => {
    await connectDb()
  })
  afterAll(async () => {
    await closeDb()
  })

  test('the asker and the conversation it is about may withdraw it; only the asker corrects it', async () => {
    const [owner, stranger] = [randomUUID(), randomUUID()]
    const [asker, about, unrelated, strangers] = [
      randomUUID(),
      randomUUID(),
      randomUUID(),
      randomUUID(),
    ]
    const id = `nuphos-${randomUUID()}`

    await agentConversations().insertMany([
      {
        sessionId: asker,
        userId: owner,
        inputRequests: [
          {
            id,
            category: 'approval',
            question: 'Approve the plan?',
            about: [about],
            askedAt: new Date(),
            status: 'open',
          },
        ],
      },
      { sessionId: about, userId: owner },
      { sessionId: unrelated, userId: owner },
      { sessionId: strangers, userId: stranger },
    ] as never[])

    expect(await updateInputRequest(about, owner, id, { question: 'Approve the new plan?' })).toBe(
      false,
    )
    expect(await withdrawInputRequest(unrelated, owner, id)).toBe(false)
    expect(await withdrawInputRequest(about, stranger, id)).toBe(false)
    expect(await withdrawInputRequest(strangers, stranger, id)).toBe(false)
    expect((await findInputRequest(asker, owner, id))?.question).toBe('Approve the plan?')

    expect(await withdrawInputRequest(about, owner, id)).toBe(true)
    expect(await findInputRequest(asker, owner, id)).toBeUndefined()
    expect(await withdrawInputRequest(about, owner, id)).toBe(false)

    await agentConversations().deleteMany({
      sessionId: { $in: [asker, about, unrelated, strangers] },
    })
  })

  test('a takeover is stamped once, on the open computer card for that display only', async () => {
    const [owner, session] = [randomUUID(), randomUUID()]
    const request = (id: string, display: number, category = 'computer', deviceId = 'dev-1') => ({
      id,
      category,
      question: 'Sign in',
      desktop: { deviceId, display, title: 'Box · :1' },
      askedAt: new Date(),
      status: 'open',
    })

    await agentConversations().insertOne({
      sessionId: session,
      userId: owner,
      inputRequests: [
        request('a', 1),
        request('b', 2),
        request('c', 1, 'approval'),
        request('d', 1, 'computer', 'mac-1'),
      ],
    } as never)

    await markDesktopTakenOver(session, 'dev-1', 1, new Date(1_000))
    await markDesktopTakenOver(session, 'dev-1', 1, new Date(9_000))
    const taken = (id: string) => findInputRequest(session, owner, id).then((r) => r?.takenOverAt)

    expect(await taken('a')).toEqual(new Date(1_000))
    expect(await taken('b')).toBeUndefined()
    expect(await taken('c')).toBeUndefined()
    // The same display number on another computer is another desktop.
    expect(await taken('d')).toBeUndefined()

    await agentConversations().deleteMany({ sessionId: session })
  })

  test('a question past its expiresAt is withdrawn; one still open or without it stays', async () => {
    const [owner, session] = [randomUUID(), randomUUID()]
    const now = new Date('2026-12-12T10:00:00Z')
    const request = (id: string, expiresAt?: Date) => ({
      id,
      category: 'approval',
      question: 'Join the call?',
      askedAt: new Date('2026-12-12T09:00:00Z'),
      status: 'open',
      ...(expiresAt ? { expiresAt } : {}),
    })

    await agentConversations().insertOne({
      sessionId: session,
      userId: owner,
      inputRequests: [
        request('past', new Date(now.getTime() - 1)),
        request('later', new Date(now.getTime() + 60_000)),
        request('never'),
      ],
    } as never)

    await withdrawExpiredInputRequests(now)
    const conversation = await agentConversations().findOne({ sessionId: session })

    expect(conversation?.inputRequests?.map((r) => r.id)).toEqual(['later', 'never'])
    // A link to it still reads.
    expect(conversation?.closedInputRequests).toEqual([
      { id: 'past', question: 'Join the call?', outcome: 'withdrawn' },
    ])

    await agentConversations().deleteMany({ sessionId: session })
  })

  test('a decided plan’s question is closed as answered', async () => {
    const [owner, session] = [randomUUID(), randomUUID()]
    const request = (id: string, planId: string) => ({
      id,
      category: 'approval',
      question: `Approve plan #${planId}?`,
      planId,
      askedAt: new Date(),
      status: 'open',
    })

    await agentConversations().insertOne({
      sessionId: session,
      userId: owner,
      inputRequests: [request('a', '7'), request('b', '8')],
    } as never)

    await resolvePlanInputRequests(session, '7')
    const conversation = await agentConversations().findOne({ sessionId: session })

    expect(conversation?.inputRequests?.map((r) => r.id)).toEqual(['b'])
    expect(conversation?.closedInputRequests).toEqual([
      { id: 'a', question: 'Approve plan #7?', outcome: 'answered' },
    ])

    await agentConversations().deleteMany({ sessionId: session })
  })

  test('dismissing while a Slack publish is pending persists resolution in the same closing write', async () => {
    const [owner, session] = [randomUUID(), randomUUID()]
    const id = `nuphos-${randomUUID()}`

    await agentConversations().insertOne({
      sessionId: session,
      userId: owner,
      inputRequests: [
        {
          id,
          category: 'approval',
          question: 'Deploy to prod?',
          askedAt: new Date(),
          status: 'open',
        },
      ],
    } as never)

    expect(await markInputRequestSlackPublishPending(session, owner, id)).toBe(true)
    const closed = await resolveInputRequestRecord(session, owner, id, {
      resolution: { source: 'mexerica', kind: 'dismissed' },
    })

    expect(closed?.resolution).toEqual({ source: 'mexerica', kind: 'dismissed' })
    expect(await markInputRequestSlackPublishPending(session, owner, id)).toBe(false)
    const conversation = await agentConversations().findOne({ sessionId: session })

    expect(conversation?.closedInputRequests).toEqual([
      {
        id,
        question: 'Deploy to prod?',
        outcome: 'answered',
        resolution: { source: 'mexerica', kind: 'dismissed' },
      },
    ])

    await agentConversations().deleteMany({ sessionId: session })
  })

  test('closing with Slack refs and $-prefixed chosenOption preserves both atomically via pipeline', async () => {
    const [owner, session] = [randomUUID(), randomUUID()]
    const id = `nuphos-${randomUUID()}`
    const ref = { workspaceId: 'T1', channel: 'C1', ts: '1700.1', teamId: 'team-1' }

    await agentConversations().insertOne({
      sessionId: session,
      userId: owner,
      inputRequests: [
        {
          id,
          category: 'preference',
          question: 'Pick budget?',
          askedAt: new Date(),
          status: 'open',
          slackMessages: [ref],
        },
      ],
    } as never)

    const closed = await resolveInputRequestRecord(session, owner, id, {
      resolution: { source: 'slack', kind: 'answered', slackUserId: 'U1', chosenOption: '$100' },
      skipSlackReconcile: true,
    })

    expect(closed?.resolution).toEqual({
      source: 'slack',
      kind: 'answered',
      slackUserId: 'U1',
      chosenOption: '$100',
    })
    expect(closed?.slackMessages).toEqual([ref])
    const conversation = await agentConversations().findOne({ sessionId: session })

    expect(conversation?.closedInputRequests).toEqual([
      {
        id,
        question: 'Pick budget?',
        outcome: 'answered',
        resolution: {
          source: 'slack',
          kind: 'answered',
          slackUserId: 'U1',
          chosenOption: '$100',
        },
        slackMessages: [ref],
      },
    ])

    await agentConversations().deleteMany({ sessionId: session })
  })

  test('distributed Slack card lock serializes cross-replica refresh vs dismiss on real MongoDB with TTL index', async () => {
    const [owner, session] = [randomUUID(), randomUUID()]
    const id = `nuphos-${randomUUID()}`
    const cardKey = `T1:C1:${randomUUID()}`
    const slackTimeline: string[] = []

    await agentConversations().insertOne({
      sessionId: session,
      userId: owner,
      inputRequests: [
        {
          id,
          category: 'approval',
          question: 'Deploy release?',
          askedAt: new Date(),
          status: 'open',
        },
      ],
    } as never)

    let releaseA: (() => void) | undefined
    const gateA = new Promise<void>((resolve) => {
      releaseA = resolve
    })
    let signalAReadOpen: (() => void) | undefined
    const aReadOpen = new Promise<void>((resolve) => {
      signalAReadOpen = resolve
    })

    const replicaARefresh = withDistributedSlackCardLock(
      cardKey,
      async (lease) => {
        const live = await findInputRequest(session, owner, id)

        if (!live) return
        signalAReadOpen?.()
        await gateA
        if (!(await lease.verifyLease())) return
        slackTimeline.push('Decision needed')
      },
      { owner: `replica-a-${randomUUID()}`, leaseMs: 5_000, renewIntervalMs: 2_000 },
    )

    // Explicit barrier: wait until Replica A holds the MongoDB lock and has read the open request.
    await aReadOpen
    await resolveInputRequestRecord(session, owner, id, {
      resolution: { source: 'mexerica', kind: 'dismissed' },
      skipSlackReconcile: true,
    })

    const replicaBDismiss = withDistributedSlackCardLock(
      cardKey,
      async (lease) => {
        if (!(await lease.verifyLease())) return
        slackTimeline.push('Dismissed in Mexerica')
      },
      { owner: `replica-b-${randomUUID()}`, leaseMs: 5_000, renewIntervalMs: 2_000 },
    )

    // Replica B cannot enter while Replica A holds the lease; release A deterministically.
    await Promise.resolve()
    expect(slackTimeline).toEqual([])
    releaseA?.()
    await Promise.all([replicaARefresh, replicaBDismiss])
    expect(slackTimeline).toEqual(['Decision needed', 'Dismissed in Mexerica'])

    // A late refresh entering after dismiss re-reads MongoDB inside the lock and skips Decision needed.
    await withDistributedSlackCardLock(
      cardKey,
      async () => {
        const live = await findInputRequest(session, owner, id)

        if (!live) return
        slackTimeline.push('Decision needed (stale)')
      },
      { owner: `replica-c-${randomUUID()}` },
    )
    expect(slackTimeline).toEqual(['Decision needed', 'Dismissed in Mexerica'])

    const enqueued = await enqueueSlackDecisionReconcileRetry({
      requestId: id,
      sessionId: session,
      ownerUserId: owner,
      teamId: 'team-mongo-lock',
      ref: { workspaceId: 'T1', channel: 'C1', ts: cardKey.split(':')[2] ?? '1700.1' },
      fallbackResolution: { source: 'mexerica', kind: 'dismissed' },
    })

    expect(enqueued).toBe(true)
    const lockIndexes = await db().collection('mexerica_slack_decision_card_locks').indexes()
    const retryIndexes = await db().collection('mexerica_slack_decision_reconcile_jobs').indexes()

    expect(lockIndexes.find((idx) => idx.key.until === 1)?.expireAfterSeconds).toBe(0)
    expect(retryIndexes.find((idx) => idx.key.expiresAt === 1)?.expireAfterSeconds).toBe(0)
    expect(retryIndexes.some((idx) => idx.key.teamId === 1)).toBe(true)
    expect(retryIndexes.some((idx) => idx.key.ownerUserId === 1)).toBe(true)
    expect(retryIndexes.some((idx) => idx.key.sessionId === 1)).toBe(true)

    await db().collection('mexerica_slack_decision_reconcile_jobs').deleteMany({ requestId: id })
    await agentConversations().deleteMany({ sessionId: session })
  })
})
