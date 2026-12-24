// MEP-1783 against a real MongoDB: a job is under the stop points of the run that opened it, what may
// have begun is never repeated by itself, and the items follow the access of their automation. Runs
// when TEST_MONGODB_URI is set.
import { randomUUID } from 'node:crypto'

import { afterAll, beforeAll, beforeEach, describe, expect, test } from 'bun:test'
import { Hono } from 'hono'
import { ObjectId } from 'mongodb'

import '@/routes/agent'
import { reportUndelivered } from '@/lib/agent/conversation-turn'
import { clearConversationPreviewTurn } from '@/lib/agent/db/conversations-runtime'
import { agentConversations, agentMessages } from '@/lib/agent/db/shared'
import { systemSender } from '@/lib/agent/message-metadata'
import {
  buildPendingUserMessage,
  clearPendingUserMessages,
  enqueuePendingUserMessage,
} from '@/lib/agent/pending-messages'
import { prepareThread } from '@/lib/agent/thread-delegation'
import { agentTriggers } from '@/lib/agent/trigger-db'
import { LOST_TURN } from '@/lib/agent/undelivered-send'
import { closeDb, connectDb } from '@/lib/db'
import { useRedis } from '@/lib/test/doubles/redis'
import { errorHandler } from '@/lib/errors'
import { signNuphosToken } from '@/lib/identity/auth'
import { cliTokens, mintCliToken } from '@/lib/identity/cli-tokens'
import { createUserSession, userSessions } from '@/lib/identity/sessions'
import { teams, users } from '@/lib/identity/shared'
import { toolError, toolResult } from '@/lib/mcp/protocol'
import { runStopPointsOf } from '@/mexerica/stop-points/answered'
import { withStopPoints } from '@/mexerica/stop-points/prompt'
import { agentTriggersRoutes } from '@/routes/agent-triggers'
import { serializeConversationDoc } from '@/routes/agent/conversation-doc'

import { withItemJobs } from './run'
import { jobBegan } from './started'
import { triggerItems } from './store'
import { itemJobToolModule } from './tool'

import type {
  PreviewToolContext,
  PreviewToolModule,
} from '@/lib/claude-code-preview/preview-tool-context'

let redisDown = false
/** Answers left before the shared store stops; undefined when it is off. */
let answersLeft: number | undefined

const emptyStore = new Proxy(
  {},
  {
    get: (_target, command) => async () =>
      command === 'ping' ? 'PONG' : command === 'llen' ? 0 : null,
  },
) as never

useRedis({
  redisEnabled: () => redisDown || answersLeft !== undefined,
  withRedis: async (ask) => {
    if (redisDown || answersLeft === undefined || answersLeft-- <= 0)
      throw new Error('Redis does not answer')

    return ask(emptyStore)
  },
})

const id = () => new ObjectId().toHexString()
const [teamId, owner, teammate] = [id(), id(), id()]
const [bot, secret, plain] = [randomUUID(), randomUUID(), randomUUID()]
const [openTrigger, secretTrigger] = [new ObjectId(), new ObjectId()]
const points = ['Enviar o e-mail', 'Pagar a conta']
const now = new Date()
const item = { key: 'order:1', version: 'v1' }
const changed = { key: 'order:1', version: 'v2' }

const conversation = (sessionId: string, extra: object = {}) =>
  ({
    sessionId,
    teamId,
    userId: owner,
    title: 'Loja',
    firstMessage: '',
    messageCount: 0,
    agentRuntime: 'claude-code',
    generalAccess: 'none',
    createdAt: now,
    lastActiveAt: now,
    ...extra,
  }) as never

let answerWith: 'started' | 'error' | 'throw' = 'started'
let beforeAnswer: ((jobId: string) => unknown) | undefined
let opened = 0
/** The real job, made by the server's own code; only the agent's turn does not run. */
const jobs: PreviewToolModule = {
  definitions: [{ name: 'create_thread', inputSchema: { type: 'object', properties: {} } }],
  handlers: (ctx) => ({
    create_thread: async (args) => {
      const { requestId } = args as { requestId: string }
      const source = await agentConversations().findOne({ sessionId: ctx.sessionId })
      const { threadId } = await prepareThread(ctx as never, source!, 'Trate', 'Pedido', {
        requestId,
      })

      await beforeAnswer?.(threadId)
      if (answerWith === 'throw') throw new Error('The agent is offline')
      if (answerWith === 'error') return toolError('The agent is offline')
      opened++

      return toolResult({ status: 'started', threadId })
    },
  }),
}

async function run() {
  const turnKey = randomUUID()
  const turn = { sessionId: bot, teamId, turnKey }
  const fires = [
    {
      id: randomUUID(),
      metadata: systemSender(`trigger:${openTrigger.toHexString()}`, 'Pedidos'),
    },
  ]
  const ctx = { ...turn, userId: owner, locale: 'pt-BR' } as PreviewToolContext

  await agentConversations().updateOne(
    { sessionId: bot },
    { $set: { claudeCodePreviewContext: { activeTurnKey: turnKey } } },
  )
  await withStopPoints(await withItemJobs(undefined, turn, 'trigger', fires), fires, turn)
  const tools = (await itemJobToolModule(ctx, jobs)).handlers(ctx)
  const last = (answer: unknown) =>
    JSON.parse((answer as { content: { text: string }[] }).content.at(-1)!.text)

  return {
    open: async (one: object) => last(await tools.create_thread!({ prompt: 'Trate', item: one })),
    check: async (one: object) => last(await tools.check_automation_items!({ items: [one] })),
  }
}

const theItem = async () => (await triggerItems().findOne({ key: item.key }))!
const store = (sessionId: string) =>
  agentMessages().insertOne({
    sessionId,
    userId: owner,
    messageId: `delegation-${sessionId}`,
    index: 0,
    role: 'user',
    parts: [{ type: 'text', text: 'Trate' }],
    createdAt: now,
    updatedAt: now,
  })
const pending = (jobId: string) => ({
  ...buildPendingUserMessage({
    renderedText: 'Trate',
    metadata: systemSender('nuphos', 'Nuphos'),
    source: 'agent.resource',
    actorUserId: owner,
  }),
  id: `delegation-${jobId}`,
})
const undelivered = (jobId: string, reason: string) =>
  reportUndelivered({ userId: owner, teamId, targetSessionId: jobId }, [pending(jobId)], reason)
const cutOff = () =>
  triggerItems().updateOne(
    { key: item.key },
    { $set: { state: 'opening', leaseUntil: new Date(0) }, $unset: { handledAt: '' } },
  )

describe.skipIf(!process.env.TEST_MONGODB_URI)('the limits of one job per item', () => {
  beforeAll(async () => {
    await connectDb()
    for (const userId of [owner, teammate])
      await users().insertOne({
        _id: new ObjectId(userId),
        name: 'Example',
        username: userId,
        email: `${userId}@example.invalid`,
        language: 'en',
        avatarURL: '',
        createdAt: now,
        updatedAt: now,
      })
    await teams().insertOne({
      _id: new ObjectId(teamId),
      name: 'Test',
      avatarUrl: '',
      ownerID: new ObjectId(owner),
      contactEmails: [],
      createdAt: now,
      updatedAt: now,
      members: [owner, teammate].map((userId) => ({
        userId: new ObjectId(userId),
        role: 'EDITOR' as const,
        joinedAt: now,
      })),
    })
    await agentTriggers().insertMany(
      [
        [openTrigger, bot],
        [secretTrigger, secret],
      ].map(([_id, targetSessionId]) => ({
        _id,
        teamId,
        userId: owner,
        name: 'Pedidos',
        triggerType: 'cron',
        targetSessionId,
        messageTemplate: 'Trate os pedidos',
        enabled: true,
        itemJobs: true,
        stopPoints: points,
        createdAt: now,
        updatedAt: now,
      })) as never,
    )
  })

  beforeEach(async () => {
    answerWith = 'started'
    beforeAnswer = undefined
    redisDown = false
    answersLeft = undefined
    opened = 0
    await triggerItems().deleteMany({ teamId })
    await agentMessages().deleteMany({ userId: owner })
    await agentConversations().deleteMany({ teamId })
    await agentConversations().insertMany([
      conversation(bot),
      conversation(plain, { avatar: '05-rembrandt' }),
      conversation(secret, { avatar: '05-rembrandt', reservedFromBots: true }),
    ])
  })

  afterAll(async () => {
    await triggerItems().deleteMany({ teamId })
    await agentMessages().deleteMany({ userId: owner })
    await agentConversations().deleteMany({ teamId })
    await agentTriggers().deleteMany({ teamId })
    await cliTokens().deleteMany({ userId: owner })
    await userSessions().deleteMany({ userId: { $in: [owner, teammate] } })
    await teams().deleteOne({ _id: new ObjectId(teamId) })
    await users().deleteMany({ _id: { $in: [new ObjectId(owner), new ObjectId(teammate)] } })
    await closeDb()
  })

  describe('stop points', () => {
    /** Starts a turn of the job with a message that names no automation. */
    const turnOf = async (sessionId: string) => {
      const turn = { sessionId, teamId, turnKey: randomUUID() }

      await agentConversations().updateOne(
        { sessionId },
        { $set: { claudeCodePreviewContext: { activeTurnKey: turn.turnKey } } },
      )

      return { turn, lead: await withStopPoints(undefined, [{ id: randomUUID() }], turn) }
    }

    test('are the job’s own before it starts, and hold in every turn it has', async () => {
      await (await run()).open(item)
      const { jobId } = await theItem()
      const job = (await agentConversations().findOne({ sessionId: jobId }))!

      expect(job.jobStopPoints).toEqual(points)
      for (let i = 0; i < 2; i++) {
        const { turn, lead } = await turnOf(jobId!)

        expect(lead).toContain('1. "Enviar o e-mail"\n2. "Pagar a conta"')
        // What a question asked now would keep.
        expect(await runStopPointsOf(turn)).toEqual({ runStopPoints: points })
        await clearConversationPreviewTurn(jobId!, teamId, turn.turnKey)
      }
      expect(serializeConversationDoc(job)).not.toHaveProperty('jobStopPoints')
    })

    test('reach a job that the job opens, and nothing opened outside such a run', async () => {
      await (await run()).open(item)
      const { jobId } = await theItem()
      const openFrom = async (sessionId: string) => {
        const { threadId } = await prepareThread(
          { userId: owner, teamId, sessionId, locale: 'en' },
          (await agentConversations().findOne({ sessionId }))!,
          'Ajude',
          'Auxiliar',
          {},
        )

        return (await agentConversations().findOne({ sessionId: threadId }))!
      }

      expect((await openFrom(jobId!)).jobStopPoints).toEqual(points)
      const free = await openFrom(plain)

      expect(free).not.toHaveProperty('jobStopPoints')
      expect((await turnOf(free.sessionId)).lead).toBeUndefined()
    })
  })

  describe('repeating', () => {
    test('a job cut off partway waits for the person, also when the item changes', async () => {
      await (await run()).open(item)
      const { jobId } = await theItem()

      await store(jobId!)
      await undelivered(jobId!, LOST_TURN)
      expect(await theItem()).toMatchObject({ state: 'failed' })
      for (const one of [item, changed]) {
        const later = await run()

        expect(await later.check(one)).toMatchObject({ open: [], waitingForOwner: ['order:1'] })
        expect(await later.open(one)).toMatchObject({ status: 'waiting_for_owner' })
      }
      expect(opened).toBe(1)
      await triggerItems().updateOne({ key: item.key }, { $set: { redo: true } })
      await (await run()).open(item)
      expect(opened).toBe(2)
    })

    test('a job refused before its message was stored is opened again', async () => {
      await (await run()).open(item)
      const { jobId } = await theItem()

      await undelivered(jobId!, 'did not run: the agent is offline')
      expect(await theItem()).toMatchObject({ state: 'failed', unstarted: true })
      expect(await (await run()).open(item)).toMatchObject({ handled: 'redone' })
      expect(opened).toBe(2)
      expect((await theItem()).unstarted).toBeUndefined()
    })

    test('a job that was deleted tells nothing, so its item waits', async () => {
      await (await run()).open(item)
      const { jobId } = await theItem()

      await undelivered(jobId!, 'did not run: the agent is offline')
      await agentConversations().deleteOne({ sessionId: jobId })
      expect((await (await run()).check(item)).waitingForOwner).toEqual(['order:1'])
      expect(opened).toBe(1)
    })

    test('one that began after its refusal is not', async () => {
      await (await run()).open(item)
      const { jobId } = await theItem()

      await undelivered(jobId!, 'did not run: the agent is offline')
      await store(jobId!)
      expect(await (await run()).open(item)).toMatchObject({ status: 'waiting_for_owner' })
      expect(opened).toBe(1)
    })

    test('an opening cut off by a restart is kept when the job began or is queued', async () => {
      for (const begin of [
        store,
        (jobId: string) => enqueuePendingUserMessage(owner, jobId, pending(jobId)),
      ]) {
        await triggerItems().deleteMany({ teamId })
        opened = 0
        await (await run()).open(item)
        const { jobId } = await theItem()

        await cutOff()
        await begin(jobId!)
        expect(await (await run()).open(item)).toMatchObject({ status: 'already_handled' })
        expect(opened).toBe(1)
        expect(await theItem()).toMatchObject({ state: 'opened', jobId })
        await clearPendingUserMessages(owner, jobId!)
        await agentMessages().deleteMany({ sessionId: jobId })
        await agentConversations().deleteOne({ sessionId: jobId })
      }
    })

    /** Later runs open nothing, whatever the version, and the person can still ask. */
    const waitsForOwner = async () => {
      expect(await theItem()).toMatchObject({ state: 'failed' })
      for (const one of [item, changed])
        expect((await (await run()).check(one)).waitingForOwner).toEqual(['order:1'])
      await triggerItems().updateOne({ key: item.key }, { $set: { redo: true } })
      expect((await (await run()).check(item)).open).toHaveLength(1)
    }

    test('an opening cut off by a restart waits when nobody can tell whether the job began', async () => {
      const doubts = [
        () => {
          redisDown = true
        },
        (jobId: string) =>
          agentConversations().updateOne(
            { sessionId: jobId },
            { $set: { claudeCodePreview: { sessionId: 'x' } as never } },
          ),
      ]

      for (const doubt of doubts) {
        await triggerItems().deleteMany({ teamId })
        opened = 0
        await (await run()).open(item)
        await cutOff()
        await doubt((await theItem()).jobId!)
        expect(await (await run()).open(item)).toMatchObject({ status: 'waiting_for_owner' })
        redisDown = false
        await waitsForOwner()
        expect(opened).toBe(1)
      }
    })

    test('a store that stops answering halfway is a doubt too', async () => {
      await (await run()).open(item)
      const { jobId } = await theItem()
      const answers = [
        [Number.MAX_SAFE_INTEGER, 'no'],
        [2, 'unknown'],
      ] as const

      for (const [left, began] of answers) {
        answersLeft = left
        expect(await jobBegan({ jobId: jobId!, userId: owner, made: true })).toBe(began)
      }
    })

    test('the run that finds an item waiting counts it as failed, and only that one', async () => {
      await (await run()).open(item)
      const { jobId } = await theItem()

      await store(jobId!)
      await undelivered(jobId!, LOST_TURN)
      expect((await (await run()).check(item)).soFar).toMatchObject({ failed: 1, already: 0 })
      for (let i = 0; i < 2; i++)
        expect(await (await run()).check(item)).toMatchObject({
          soFar: { failed: 0, already: 1 },
          waitingForOwner: ['order:1'],
        })
    })

    test('so does an error on opening while the shared store does not answer', async () => {
      answerWith = 'error'
      beforeAnswer = () => {
        redisDown = true
      }
      expect(await (await run()).open(item)).toMatchObject({ handled: 'failed' })
      redisDown = false
      await waitsForOwner()
    })

    test('a stored message settles it even while the shared store does not answer', async () => {
      await (await run()).open(item)
      const { jobId } = await theItem()

      await cutOff()
      await store(jobId!)
      redisDown = true
      expect(await (await run()).open(item)).toMatchObject({ status: 'already_handled' })
      expect(await theItem()).toMatchObject({ state: 'opened', jobId })
    })

    test('a ready job that did not begin is resumed, never replaced by another', async () => {
      await (await run()).open(item)
      const { jobId } = await theItem()

      await cutOff()
      // No agent answers here, so the resumed job cannot start: it keeps its place for a later run.
      await expect((await run()).open(changed)).rejects.toThrow()
      expect(await theItem()).toMatchObject({ state: 'opening', jobId })
      expect(opened).toBe(1)
    })

    test('an error on opening gives the item back only when the job did nothing', async () => {
      answerWith = 'error'
      expect(await (await run()).open(item)).toMatchObject({ handled: 'failed' })
      expect(await theItem()).toMatchObject({ state: 'waiting' })
      answerWith = 'throw'
      await expect((await run()).open(item)).rejects.toThrow('offline')
      expect(await theItem()).toMatchObject({ state: 'waiting' })
      beforeAnswer = store
      await expect((await run()).open(item)).rejects.toThrow('offline')
      expect(await theItem()).toMatchObject({ state: 'opened' })
      expect(await (await run()).open(item)).toMatchObject({ status: 'already_handled' })
    })
  })

  describe('the list', () => {
    const app = new Hono().route('/agent/triggers', agentTriggersRoutes).onError(errorHandler)
    const get = (token: string, trigger: ObjectId, tail = '', team = `?teamId=${teamId}`) =>
      app.request(`/agent/triggers/${trigger.toHexString()}${tail}${team}`, {
        headers: { authorization: `Bearer ${token}` },
      })
    const again = (token: string, trigger: ObjectId, itemId: string) =>
      app.request(`/agent/triggers/${trigger.toHexString()}/items/${itemId}?teamId=${teamId}`, {
        method: 'PATCH',
        headers: { authorization: `Bearer ${token}`, 'content-type': 'application/json' },
        body: JSON.stringify({ again: true }),
      })
    const row = (trigger: ObjectId, jobId: string) => ({
      _id: `${trigger.toHexString()}-1`,
      triggerId: trigger.toHexString(),
      sessionId: bot,
      userId: owner,
      teamId,
      key: 'order:1',
      state: 'opened' as const,
      jobId,
      serial: 1,
      tries: 1,
      run: { id: 'r', at: now, outcome: 'new' as const },
      seenAt: now,
      deleteAt: new Date(now.getTime() + 60_000),
    })

    beforeEach(async () => {
      await agentConversations().insertOne(
        conversation(`job-${secret}`, { title: 'Diário', parentSessionId: secret }),
      )
      await triggerItems().insertMany([
        row(openTrigger, plain),
        row(secretTrigger, `job-${secret}`),
      ])
    })

    test('answers its owner, for a reserved Bot too, and nobody else in the team', async () => {
      const mine = await createUserSession(owner)
      const other = await createUserSession(teammate)

      for (const trigger of [openTrigger, secretTrigger]) {
        expect((await get(mine, trigger, '/items')).status).toBe(200)
        expect((await get(other, trigger, '/items')).status).toBe(404)
        expect((await again(other, trigger, row(trigger, '')._id)).status).toBe(404)
      }
      expect((await again(mine, openTrigger, row(openTrigger, '')._id)).status).toBe(200)
      // The automation itself is refused without its team, and so are its items.
      expect((await get(mine, openTrigger, '', '')).status).toBe(404)
      expect((await get(mine, openTrigger, '/items', '')).status).toBe(404)
    })

    test('answers no other Bot about a reserved one, as its automation does not', async () => {
      const agent = (botSessionId?: string) =>
        mintCliToken({
          kind: 'agent',
          userId: owner,
          teamId,
          name: 'Bot',
          ...(botSessionId ? { botSessionId } : {}),
        })
      const tokens = [
        (await agent()).token,
        (await agent(plain)).token,
        signNuphosToken(owner, 600, plain),
      ]

      for (const token of tokens) {
        const automation = await get(token, secretTrigger)
        const items = await get(token, secretTrigger, '/items')

        expect(automation.status).not.toBe(200)
        expect(items.status).toBe(automation.status)
        expect(await items.text()).not.toContain('Diário')
        expect((await again(token, openTrigger, row(openTrigger, '')._id)).status).toBe(403)
      }
      // A job of a reserved Bot is never named in another automation's list.
      await triggerItems().updateOne(
        { _id: row(openTrigger, '')._id },
        { $set: { jobId: `job-${secret}` } },
      )
      expect(await (await get(tokens[0]!, openTrigger, '/items')).text()).not.toContain('Diário')
    })

    test('is refused to an owner who left the team', async () => {
      const mine = await createUserSession(owner)
      const members = (await teams().findOne({ _id: new ObjectId(teamId) }))!.members

      await teams().updateOne(
        { _id: new ObjectId(teamId) },
        { $set: { members: members.filter(({ userId }) => userId.toHexString() !== owner) } },
      )
      try {
        for (const team of ['', `?teamId=${teamId}`])
          expect((await get(mine, openTrigger, '/items', team)).status).not.toBe(200)
      } finally {
        await teams().updateOne({ _id: new ObjectId(teamId) }, { $set: { members } })
      }
    })
  })
})
