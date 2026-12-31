import { randomUUID } from 'node:crypto'

import { afterAll, afterEach, beforeAll, describe, expect, spyOn, test } from 'bun:test'
import { Hono } from 'hono'
import { Collection, ObjectId } from 'mongodb'

import { config } from '@/config'
import { agentConversations, agentMessages } from '@/lib/agent/db/shared'
import { systemSender } from '@/lib/agent/message-system-sender'
import { connectDb, closeDb } from '@/lib/db'
import { errorHandler } from '@/lib/errors'
import { useIdentity } from '@/lib/test/doubles/identity'
import { finishPreviewTurn } from '@/routes/agent/chat-preview-finish'

import { reserveCorrectionTurn } from './dispatch-correction-turn'
import { bergaRequests } from './dispatch-store'
import { createBergaRoutes } from './routes'

import type { TeamAuthVariables } from '@/lib/identity/request-variables'
import type { AgentRun } from '@/routes/agent/types'

const scope = { teamId: new ObjectId().toHexString(), userId: new ObjectId().toHexString() }
let member = true

useIdentity({
  getTeamMembership: (user) =>
    Promise.resolve(member && user === scope.userId ? { role: 'MEMBER' } : null),
})

function appFor(userId = scope.userId, signedIn = true) {
  const app = new Hono<{ Variables: TeamAuthVariables }>()

  app.onError(errorHandler)
  app.use('*', async (c, next) => {
    c.set('teamId', scope.teamId)
    c.set('userId', userId)
    if (signedIn) c.set('sessionId', 'person')
    await next()
  })

  return app.route('/berga', createBergaRoutes())
}

async function fixture() {
  const originId = randomUUID()
  const botId = randomUUID()
  const sourceId = randomUUID()
  const requestId = randomUUID().replaceAll('-', '').repeat(2)
  const key = 'berga:1234567890abcdef:12345678901234567890abcd:0'
  const base = {
    ...scope,
    title: 'Delivery',
    firstMessage: '',
    messageCount: 1,
    createdAt: new Date(),
    lastActiveAt: new Date(),
    generalAccess: 'none' as const,
  }
  const origin = {
    ...base,
    sessionId: originId,
    title: 'Berga',
    metadata: { source: 'agent.berga' },
  }

  await agentConversations().insertMany([
    origin,
    {
      ...base,
      sessionId: botId,
      title: 'Ana',
      avatar: '05-rembrandt',
      agentRuntime: 'claude-code',
    },
    {
      ...base,
      sessionId: sourceId,
      metadata: { source: 'agent.thread' },
      parentSessionId: botId,
      delegation: { requestId: key, promptHash: 'step-hash', ready: true },
    },
  ])
  await bergaRequests().insertOne({
    ...scope,
    _id: requestId,
    originSessionId: originId,
    title: 'Proposal',
    locale: 'en',
    status: 'done',
    createdAt: new Date(),
    updatedAt: new Date(),
    turnKey: 'turn',
    deadlineAt: new Date(),
    stepsHash: 'steps',
    steps: [
      {
        index: 0,
        key,
        botId,
        title: 'Date',
        prompt: 'Check Friday',
        dependsOn: [],
        prepared: true,
        status: 'done',
        sessionId: sourceId,
      },
    ],
  })
  const metadata = {
    version: 1 as const,
    source: 'nuphos' as const,
    sentAt: new Date().toISOString(),
    sender: { type: 'user' as const, id: scope.userId, displayName: 'Owner' },
  }

  for (const [index, [messageId, text]] of [
    ['due', 'Due Monday. Private details.'],
    ['moved', 'Due Tuesday. Other topic.'],
    ['other', 'Use the new logo.'],
  ].entries()) {
    await agentMessages().insertOne({
      userId: scope.userId,
      sessionId: sourceId,
      messageId: messageId!,
      index,
      role: 'user',
      createdAt: new Date(),
      updatedAt: new Date(),
      metadata,
      parts: [{ type: 'text', text }],
    })
  }
  const path = `/berga/corrections/${sourceId}`
  const app = appFor()
  const confirm = (messageId = 'due', excerpt = 'Due Monday.', replaces?: string) =>
    app.request(path, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ messageId, excerpt, originSessionId: originId, replaces }),
    })
  const turn = { ...scope, sessionId: originId, origin: 'trigger' as const }
  const result = {
    id: `berga-result-${requestId}`,
    role: 'user' as const,
    metadata: systemSender('berga', 'Berga'),
    parts: [],
  }

  return { origin, originId, sourceId, requestId, metadata, path, app, confirm, turn, result }
}

describe.skipIf(!process.env.TEST_MONGODB_URI)('private Berga corrections', () => {
  beforeAll(connectDb)
  afterAll(closeDb)
  afterEach(async () => {
    member = true
    await Promise.all([
      bergaRequests().deleteMany(scope),
      agentConversations().deleteMany(scope),
      agentMessages().deleteMany({ userId: scope.userId }),
    ])
  })

  test('requires the exact approved owner excerpt and dedupes simultaneous confirmations', async () => {
    const f = await fixture()

    expect(await (await f.app.request(f.path)).json()).toMatchObject({
      available: true,
      closed: true,
      title: 'Proposal',
    })
    expect((await appFor(scope.userId, false).request(f.path)).status).toBe(403)
    expect(await (await appFor(randomUUID()).request(f.path)).json()).toEqual({ available: false })
    expect((await f.confirm('due', 'Invented')).status).toBe(409)
    const confirmed = await Promise.all([f.confirm(), f.confirm()])

    expect(confirmed.map((response) => response.status)).toEqual([200, 200])
    const doc = await bergaRequests().findOne({ _id: f.requestId })

    expect(doc?.corrections?.map(({ excerpt }) => excerpt)).toEqual(['Due Monday.'])
    expect(doc?.status).toBe('done')
    expect(doc?.steps[0]?.status).toBe('done')
  })

  test('going back to an earlier excerpt replaces the current one, and a replaced one is refused', async () => {
    const f = await fixture()
    const saved = async () =>
      (await bergaRequests().findOne({ _id: f.requestId }))!.corrections!.at(-1)!.id
    const current = async () =>
      ((await (await f.app.request(f.path)).json()) as { previous: { excerpt: string }[] }).previous

    expect((await f.confirm()).status).toBe(200)
    const first = await saved()

    expect((await f.confirm('moved', 'Due Tuesday.', first)).status).toBe(200)
    const second = await saved()

    expect((await f.confirm()).status).toBe(409)
    expect((await f.confirm('due', 'Due Monday.', second)).status).toBe(200)
    expect((await f.confirm('due', 'Due Monday.', second)).status).toBe(200)
    expect((await current()).map(({ excerpt }) => excerpt)).toEqual(['Due Monday.'])
  })

  test('a related result reads once, a cut can retry, and supersession preserves other corrections', async () => {
    const f = await fixture()

    expect((await f.confirm()).status).toBe(200)
    const old = (await bergaRequests().findOne({ _id: f.requestId }))!.corrections![0]!.id

    expect((await f.confirm('other', 'Use the new logo.')).status).toBe(200)
    expect((await f.confirm('moved', 'Due Tuesday.', old)).status).toBe(200)
    expect(
      await reserveCorrectionTurn(
        f.turn,
        f.origin,
        [{ ...f.result, id: `berga-result-${'b'.repeat(64)}` }],
        'other',
      ),
    ).toBeUndefined()

    const first = await reserveCorrectionTurn(f.turn, f.origin, [f.result], 'first')

    expect(first?.text).toContain('Due Tuesday.')
    expect(first?.text).toContain('Use the new logo.')
    expect(first?.text).not.toContain('Due Monday.')
    expect(first?.text).not.toContain('Other topic.')
    expect(await reserveCorrectionTurn(f.turn, f.origin, [f.result], 'competing')).toBeUndefined()
    await first?.release()
    const second = await reserveCorrectionTurn(f.turn, f.origin, [f.result], 'second')

    expect(second?.text).toEqual(first?.text)
    const reactionsEnabled = config.mexericaReactions.enabled

    config.mexericaReactions.enabled = true
    try {
      using sticker = spyOn(Collection.prototype, 'findOneAndUpdate').mockRejectedValueOnce(
        new Error('Sticker storage is temporarily unavailable'),
      )

      await finishPreviewTurn({
        ...scope,
        run: { streamId: 'second', abortController: new AbortController() } as AgentRun,
        sessionId: f.originId,
        messages: [
          { id: 'second', role: 'user', parts: [{ type: 'text', text: 'Review the date' }] },
        ],
        firstMessage: 'Review the date',
        locale: 'en',
        provider: 'claude-code',
        requestId: 'review-date',
        text: 'The date is now Tuesday.',
        reasoning: '',
        toolSteps: [],
        finalStepStart: 0,
        steered: [],
        memory: null,
        emit: () => {},
        bergaCorrectionReceipt: second?.receipt,
      })
      expect(sticker).toHaveBeenCalled()
    } finally {
      config.mexericaReactions.enabled = reactionsEnabled
    }

    expect(
      await agentMessages().findOne({ sessionId: f.originId, messageId: 'second-reply' }),
    ).toMatchObject({ role: 'assistant', parts: expect.arrayContaining([second?.receipt]) })
    // Simulate a restart after saving the answer but before clearing the lease.
    await bergaRequests().updateOne(
      { _id: f.requestId },
      { $set: { 'corrections.$[entry].claim.until': new Date(0) } },
      { arrayFilters: [{ 'entry.claim.streamId': 'second' }] },
    )
    expect(await reserveCorrectionTurn(f.turn, f.origin, [f.result], 'restart')).toBeUndefined()
    expect(
      (await bergaRequests().findOne({ _id: f.requestId }))?.corrections?.filter(
        ({ consumedAt }) => consumedAt,
      ),
    ).toHaveLength(2)
  })

  test('a new correction in an old request is not blocked by expired or unreadable records', async () => {
    const f = await fixture()
    const past = new Date(Date.now() - 31 * 86_400_000)

    await bergaRequests().updateOne({ _id: f.requestId }, { $set: { updatedAt: past } })
    expect((await f.confirm()).status).toBe(200)
    const revived = (await bergaRequests().findOne({ _id: f.requestId }))!
    const correction = revived.corrections![0]!

    await bergaRequests().insertMany(
      Array.from({ length: 44 }, (_, i) => ({
        ...revived,
        _id: randomUUID(),
        updatedAt: new Date(),
        corrections: [
          {
            ...correction,
            confirmedAt: i % 2 ? past : new Date(+correction.confirmedAt + 1),
          },
        ],
        steps: revived.steps.map((step) => ({ ...step, sessionId: randomUUID() })),
      })),
    )
    const direct = await reserveCorrectionTurn(
      { ...f.turn, origin: 'user', humanTurn: true, signedIn: true },
      f.origin,
      [{ id: 'review-old', role: 'user', metadata: f.metadata, parts: [] }],
      'review-old',
    )

    expect(direct?.text).toContain('Due Monday.')
    await direct?.release()
  })

  test('an authored correction remains pending when access changes or an automation asks', async () => {
    const f = await fixture()

    expect((await f.confirm()).status).toBe(200)
    expect(
      await reserveCorrectionTurn(
        { ...f.turn, scheduledTriggerId: 'routine' },
        f.origin,
        [f.result],
        'routine',
      ),
    ).toBeUndefined()
    await agentConversations().updateOne(
      { sessionId: f.sourceId },
      { $set: { generalAccess: 'view' } },
    )
    expect(await reserveCorrectionTurn(f.turn, f.origin, [f.result], 'shared')).toBeUndefined()
    await agentConversations().updateOne(
      { sessionId: f.sourceId },
      { $set: { generalAccess: 'none' } },
    )
    member = false
    expect(await reserveCorrectionTurn(f.turn, f.origin, [f.result], 'member-left')).toBeUndefined()
    member = true
    const direct = await reserveCorrectionTurn(
      { ...f.turn, origin: 'user', humanTurn: true, signedIn: true },
      f.origin,
      [{ id: 'please-review', role: 'user', metadata: f.metadata, parts: [] }],
      'review',
    )

    expect(direct?.text).toContain('Due Monday.')
    await direct?.release()
  })
})
