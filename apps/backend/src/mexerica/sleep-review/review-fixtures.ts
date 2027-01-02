import { randomUUID } from 'node:crypto'

import { afterAll, beforeAll, mock } from 'bun:test'
import { ObjectId } from 'mongodb'

import { agentConversations, agentMessages } from '@/lib/agent/db'
import { closeDb, connectDb, db } from '@/lib/db'
import { teams, users } from '@/lib/identity/shared'
import { mexericaAiAccessGrants } from '@/mexerica/ai-gateway-account'
import { aiGatewayUsage } from '@/mexerica/ai-gateway-store'

import { beforeMachine } from './review'
import { sleepReviews } from './store'

import type { AgentConversation } from '@/lib/agent/db'
import type { BotDispatchTurnJob } from '@/lib/agent/thread-queue'

export const owner = new ObjectId()
const requester = new ObjectId()

export const team = new ObjectId()
export const teamId = team.toHexString()
export const ownerId = owner.toHexString()
export const requesterId = requester.toHexString()
export const deviceId = randomUUID()
export const now = new Date()
export const sha = 'c'.repeat(40)
const devices = () => db().collection('agent_devices')

export const reviewAnswer = JSON.stringify({
  kind: 'review',
  summary: 'A small change.',
  findings: [],
})

export async function fixture() {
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

  await agentConversations().insertMany([
    conversation,
    {
      sessionId: job.botSessionId,
      teamId,
      userId: ownerId,
      avatar: '05-rembrandt',
      title: 'Review Bot',
      firstMessage: '',
      messageCount: 0,
      createdAt: now,
      lastActiveAt: now,
      participantIds: [requesterId],
    },
  ])
  const comments: string[] = []
  const deps = {
    enabled: () => true,
    revalidate: mock(async () => true),
    read: mock(async () => ({
      kind: 'diff' as const,
      diff: { headSha: sha, files: [{ filename: 'a.ts', patch: '+export {}' }], unread: [] },
    })),
    complete: mock(async () => reviewAnswer),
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

  return { conversation, job, deps, run, row, messages, comments }
}

export function useReviewFixtures() {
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
    await teams().insertOne({
      _id: team,
      ownerID: owner,
      name: 'Review team',
      avatarUrl: '',
      contactEmails: [],
      members: [{ userId: requester, role: 'EDITOR', joinedAt: now }],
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
      teams().deleteOne({ _id: team }),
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
}
