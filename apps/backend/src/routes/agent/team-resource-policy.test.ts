// Modified by Guilherme Vasques Ltda for Mexerica. See NOTICE.
import { beforeEach, expect, mock, test } from 'bun:test'
import { ObjectId } from 'mongodb'

import { agentConversations, getConversation, getReadableConversation } from '@/lib/agent/db'
import { conversationAccess } from '@/lib/agent/db/access'
import { teams } from '@/lib/identity/shared'
import { runInTokenTeamScope } from '@/lib/identity/token-team-scope'
import { useDb } from '@/lib/test/doubles/db'
import { portabilityDb } from '@/lib/test/runtime-portability-db'
import { botAccess, teamAccess } from '@/mexerica/bot-storage/access'
import { storageSpaces } from '@/mexerica/bot-storage/store'

import { requireConversationRouteAccess } from './conversation-route-access'
import { assertConversationSendable, assertConversationWritable } from './team-scope'

import type { AgentConversation } from '@/lib/agent/db'

const team = new ObjectId('aaaaaaaaaaaaaaaaaaaaaaaa')
const creator = new ObjectId('bbbbbbbbbbbbbbbbbbbbbbbb')
const reader = new ObjectId('cccccccccccccccccccccccc')
const teamId = team.toHexString()
const creatorId = creator.toHexString()
const readerId = reader.toHexString()
const createdAt = new Date('2026-01-01T00:00:00Z')

let memory = portabilityDb()

useDb({ db: () => memory })

beforeEach(async () => {
  memory = portabilityDb()
  await teams().insertOne({
    _id: team,
    name: 'Equipe de teste',
    ownerID: creator,
    avatarUrl: '',
    contactEmails: [],
    createdAt,
    updatedAt: createdAt,
    members: [
      { userId: creator, role: 'ADMINISTRATOR', joinedAt: createdAt },
      { userId: reader, role: 'VIEWER', joinedAt: createdAt },
    ],
  })
  for (const conversation of [
    { sessionId: 'team-agent', userId: creatorId, teamId, avatar: 'ada' },
    { sessionId: 'team-history', userId: creatorId, teamId, generalAccess: 'view' },
    { sessionId: 'personal', userId: creatorId },
  ] satisfies Pick<
    AgentConversation,
    'sessionId' | 'userId' | 'teamId' | 'avatar' | 'generalAccess'
  >[]) {
    await agentConversations().insertOne(conversation as AgentConversation)
  }
  for (const [kind, ref] of [
    ['bot', 'team-agent'],
    ['team', teamId],
  ] as const) {
    await storageSpaces().insertOne({
      _id: ref,
      teamId,
      kind,
      ref,
      payerUserId: creatorId,
      location: { provider: 'local' },
      createdAt,
      updatedAt: createdAt,
    })
  }
})

async function removeCreatorMembership() {
  await teams().updateOne(
    { _id: team, members: { $elemMatch: { userId: creator } } },
    { $set: { 'members.$.deletedAt': new Date('2026-02-01T00:00:00Z') } },
  )
}

function storageContext(userId: string, params: Record<string, string>) {
  return {
    get: (name: string) => (name === 'userId' ? userId : undefined),
    req: {
      param: (name: string) => params[name],
      query: (name: string) => params[name],
      header: () => undefined,
    },
  } as unknown as Parameters<typeof botAccess>[0]
}

test('current memberships preserve ownership and the viewer role', async () => {
  expect(await getConversation('team-agent', creatorId)).toMatchObject({ teamId })
  expect(
    await botAccess(storageContext(creatorId, { sessionId: 'team-agent', teamId })),
  ).toMatchObject({
    write: true,
    purge: true,
  })
  const history = await getReadableConversation('team-history', readerId, teamId)

  expect(history && conversationAccess(history, readerId)).toBe('view')
  expect(await teamAccess(storageContext(readerId, { teamId }))).toMatchObject({
    write: false,
    purge: false,
  })
})

test('a removed creator loses team access and the active viewer keeps the stored history', async () => {
  await removeCreatorMembership()
  expect(await getConversation('team-agent', creatorId)).toBeNull()
  expect(await getReadableConversation('team-history', creatorId, teamId)).toBeNull()
  expect(await getReadableConversation('team-history', readerId, teamId)).toMatchObject({
    userId: creatorId,
    generalAccess: 'view',
  })
  expect(await agentConversations().findOne({ sessionId: 'team-agent' })).toMatchObject({
    userId: creatorId,
    teamId,
  })
})

test('team-scoped access to agent files requires current membership', async () => {
  await removeCreatorMembership()
  await expect(
    runInTokenTeamScope(teamId, () =>
      botAccess(storageContext(creatorId, { sessionId: 'team-agent' })),
    ),
  ).rejects.toMatchObject({ status: 403 })
})

test('send and write policies require membership for a team-owned conversation', async () => {
  await removeCreatorMembership()
  await expect(assertConversationSendable('team-history', creatorId, teamId)).rejects.toMatchObject(
    {
      status: 403,
    },
  )
  await expect(assertConversationWritable('team-history', creatorId, teamId)).rejects.toMatchObject(
    {
      status: 403,
    },
  )
})

test('the conversation route gate checks the resource team before calling its handler', async () => {
  await removeCreatorMembership()
  const context = (userId: string, sessionId: string) => storageContext(userId, { sessionId })
  const next = mock(() => Promise.resolve())

  await expect(
    requireConversationRouteAccess(context(creatorId, 'team-agent'), next),
  ).rejects.toMatchObject({ status: 404 })
  await expect(
    requireConversationRouteAccess(context(readerId, 'team-history'), next),
  ).resolves.toBeUndefined()
  await expect(
    requireConversationRouteAccess(context(creatorId, 'personal'), next),
  ).resolves.toBeUndefined()
  expect(next).toHaveBeenCalledTimes(2)
})

test('personal resources remain available to their owner after team membership ends', async () => {
  await removeCreatorMembership()
  expect(await getConversation('personal', creatorId)).toMatchObject({ userId: creatorId })
  expect(await getReadableConversation('personal', creatorId)).toMatchObject({ userId: creatorId })
  expect(await assertConversationSendable('personal', creatorId, undefined)).toMatchObject({
    userId: creatorId,
  })
})
