import { randomUUID } from 'node:crypto'

import { afterAll, beforeAll, describe, expect, mock, test } from 'bun:test'
import { ObjectId } from 'mongodb'

import { config } from '@/config'
import { agentConversations, agentMessages } from '@/lib/agent/db'
import { getAgentDevice } from '@/lib/agent/devices/store'
import { AppError } from '@/lib/errors'
import { closeDb, connectDb, db } from '@/lib/db'
import { users } from '@/lib/identity/shared'
import { mexericaAiAccessGrants } from '@/mexerica/ai-gateway-account'
import { aiGatewayUsage } from '@/mexerica/ai-gateway-store'
import { completeViaMexericaAi } from '@/mexerica/berga/autopilot-gateway'
import { BotDispatchTransientError } from '@/mexerica/bot-dispatch/idempotency'

import { beforeMachine } from './review'
import { sleepReviews } from './store'

import type { AgentConversation } from '@/lib/agent/db'
import type { BotDispatchTurnJob } from '@/lib/agent/thread-queue'

const owner = new ObjectId()
const requester = new ObjectId()
const teamId = new ObjectId().toHexString()
const ownerId = owner.toHexString()
const requesterId = requester.toHexString()
const deviceId = randomUUID()
const now = new Date()
const sha = 'c'.repeat(40)
const devices = () => db().collection('agent_devices')
const reviewAnswer = JSON.stringify({ kind: 'review', summary: 'A small change.', findings: [] })

async function fixture() {
  const sessionId = randomUUID()
  const job: BotDispatchTurnJob = {
    sessionId,
    teamId,
    userId: ownerId,
    verifiedActorUserId: requesterId,
    deliveryId: randomUUID(),
    messageId: randomUUID(),
    botSessionId: randomUUID(),
    senderName: 'GitHub',
    locale: 'en',
    provider: 'github',
    promptText: '@mexerica code-review',
    resourceKey: 'github/77/34/7',
    externalActor: {
      provider: 'github',
      providerUserId: '51',
      installationId: 77,
      repository: 'acme/app',
      login: 'reviewer',
    },
    resourceScope: { key: 'github/77/34/7', provider: 'github', integrationId: '77' },
  }
  const conversation: AgentConversation = {
    sessionId,
    teamId,
    userId: ownerId,
    parentSessionId: job.botSessionId,
    runtimeId: `local_${ownerId}_${deviceId}`,
    title: 'Change',
    firstMessage: job.promptText,
    messageCount: 0,
    createdAt: now,
    lastActiveAt: now,
    linkedResources: [
      {
        ...job.resourceScope,
        id: randomUUID(),
        resourceId: '34/7',
        repository: 'acme/app',
        number: 7,
        title: 'Change',
        state: 'open',
        url: 'https://github.com/acme/app/pull/7',
        linkedAt: now.toISOString(),
      },
    ],
  }

  await agentConversations().insertOne(conversation)
  const comments: string[] = []
  const deps = {
    enabled: () => true,
    revalidate: mock(async () => true),
    read: mock(async () => ({
      kind: 'diff' as const,
      diff: { headSha: sha, files: [{ filename: 'a.ts', patch: '+export {}' }], unread: [] },
    })),
    complete: mock<typeof completeViaMexericaAi>(async () => reviewAnswer),
    findComment: mock(async () => (comments.length ? '1' : undefined)),
    postComment: mock(
      async (_installation: number, _repo: string, _number: number, body: string) => {
        comments.push(body)

        return '1'
      },
    ),
    wake: mock(async () => true),
  }
  const run = (overrides?: Partial<NonNullable<Parameters<typeof beforeMachine>[2]>>) =>
    beforeMachine(conversation, job, { ...deps, ...overrides })
  const row = () => sleepReviews().findOne({ _id: job.messageId })
  const messages = () => agentMessages().find({ sessionId }).sort({ index: 1 }).toArray()

  return { job, deps, run, row, messages, comments }
}

describe.skipIf(!process.env.TEST_MONGODB_URI)('review while a Box sleeps', () => {
  beforeAll(async () => {
    await connectDb()
    await users().insertOne({
      _id: owner,
      email: 'owner@example.test',
      name: 'Owner',
      username: `review-${ownerId}`,
      avatarURL: '',
      language: 'en-US',
      signupSource: { via: 'email' },
      createdAt: now,
      updatedAt: now,
    })
    await devices().insertOne({
      userId: ownerId,
      deviceId,
      box: {
        provider: 'instabox',
        accountId: 'team-owned',
        teamId,
        sandboxId: 'fixture',
        idleMinutes: 10,
      },
    })
  })
  afterAll(async () => {
    await Promise.all([
      users().deleteOne({ _id: owner }),
      mexericaAiAccessGrants().deleteOne({ _id: ownerId }),
      aiGatewayUsage().deleteMany({ teamId }),
      db()
        .collection<{ _id: string }>('mexerica_ai_gateway_counters')
        .deleteMany({ _id: { $regex: `^${ownerId}:` } }),
      devices().deleteOne({ deviceId }),
      sleepReviews().deleteMany({ teamId }),
      agentConversations().deleteMany({ teamId }),
      agentMessages().deleteMany({ userId: ownerId }),
    ])
    await closeDb()
  })

  test('a pull request is reviewed while the Box sleeps and nothing wakes it', async () => {
    const { deps, run, row } = await fixture()

    expect(await run()).toBe('reviewed')
    expect(deps.wake).not.toHaveBeenCalled()
    expect(deps.complete).toHaveBeenCalledTimes(1)
    const saved = await row()

    expect(saved).toMatchObject({ state: 'done', headSha: sha })
    expect(saved?.body).toBeUndefined()
    expect(+saved!.savedUntil! - +saved!.at).toBe(600_000)
  })

  test('the review is in the conversation and on the pull request, once each after a retry', async () => {
    const { deps, job, run, messages, comments, row } = await fixture()
    const lostResponse = async (...args: Parameters<typeof deps.postComment>) => {
      await deps.postComment(...args)
      throw new BotDispatchTransientError('Did not receive the response')
    }

    await expect(run({ postComment: lostResponse })).rejects.toBeInstanceOf(
      BotDispatchTransientError,
    )
    expect((await row())?.state).toBe('answered')
    expect(await run()).toBe('reviewed')
    expect(await run()).toBe('reviewed')
    expect(deps.complete).toHaveBeenCalledTimes(1)
    expect(comments).toHaveLength(1)
    expect(comments[0]).toContain('Review completed without waking the computer')
    expect(comments[0]).toContain(`/open/teams/${job.teamId}/agent/${job.sessionId})`)
    expect((await messages()).map(({ role, messageId }) => [role, messageId])).toEqual([
      ['user', job.messageId],
      ['assistant', `${job.messageId}-review`],
    ])
  })

  test('work that needs the machine wakes the Box and keeps why', async () => {
    const { run, deps, row } = await fixture()

    expect(await run({ complete: async () => '{"kind":"machine","reason":"run"}' })).toBe('go')
    expect(deps.wake).toHaveBeenCalledTimes(1)
    expect(deps.postComment).not.toHaveBeenCalled()
    expect(await row()).toMatchObject({ state: 'woke', reason: 'run' })
  })

  test('a review opens no connection to the Box', async () => {
    const { run, deps, messages } = await fixture()
    const before = await getAgentDevice(ownerId, deviceId)

    expect(await run()).toBe('reviewed')
    expect(deps.wake).not.toHaveBeenCalled()
    expect(await getAgentDevice(ownerId, deviceId)).toEqual(before)
    expect(await messages()).toHaveLength(2)
  })

  test('the Bot owner pays, and without access the Box wakes', async () => {
    const fetchModel = mock(async () =>
      Response.json({
        choices: [{ finish_reason: 'stop', message: { content: reviewAnswer } }],
        usage: { prompt_tokens: 30, completion_tokens: 20, total_tokens: 50 },
      }),
    )
    const complete: typeof completeViaMexericaAi = (...[scope, system, prompt, signal, options]) =>
      completeViaMexericaAi(scope, system, prompt, signal, {
        ...options,
        fetch: Object.assign(fetchModel, { preconnect: fetch.preconnect }),
        settings: {
          ...config.mexericaAiGateway,
          enabled: true,
          url: 'https://gateway.example.test/compat',
          routes: [{ id: 'review', route: 'openrouter/review' }],
          allowedUsers: [],
          dailyRequestsPerPerson: 1,
          dailyTokensPerPerson: 10_000,
          dailyUsd: 10,
        },
      })
    const blocked = await fixture()

    expect(await blocked.run({ complete })).toBe('go')
    expect(await blocked.row()).toMatchObject({ reason: 'no_ai', state: 'woke' })
    expect(fetchModel).not.toHaveBeenCalled()
    await mexericaAiAccessGrants().insertOne({ _id: ownerId, source: 'test', grantedAt: now })
    const allowed = await fixture()

    expect(await allowed.run({ complete })).toBe('reviewed')
    expect(await allowed.run({ complete })).toBe('reviewed')
    expect(fetchModel).toHaveBeenCalledTimes(1)
    const usage = await aiGatewayUsage().find({ teamId }).toArray()

    expect(usage).toHaveLength(1)
    expect(usage[0]?.userId).toBe(ownerId)
    expect(usage[0]?.userId).not.toBe(requesterId)
    const exhausted = await fixture()

    expect(await exhausted.run({ complete })).toBe('go')
    expect(await exhausted.row()).toMatchObject({ state: 'woke', reason: 'no_ai' })
    expect(fetchModel).toHaveBeenCalledTimes(1)
  })

  test('an interrupted provider call is never repeated and a refused wake stops the turn', async () => {
    const { deps, run, row } = await fixture()

    await expect(
      run({
        revalidate: async () => {
          throw new Error('Worker lost access to MongoDB')
        },
      }),
    ).rejects.toThrow()
    const saved = await row()

    await sleepReviews().updateOne(
      { _id: saved!._id },
      { $set: { state: 'asking' }, $unset: { body: '' } },
    )
    const refused = async () => {
      throw new AppError(402, 'box_vcpu_limit', 'Box limit')
    }

    expect(await run({ wake: refused })).toBe('refused')
    expect(await row()).toMatchObject({ state: 'woke', reason: 'interrupted' })
    expect(deps.complete).toHaveBeenCalledTimes(1)
  })
})
