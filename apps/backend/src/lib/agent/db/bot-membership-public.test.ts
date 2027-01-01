// Modified by Guilherme Vasques Ltda for Mexerica. See NOTICE.
import { beforeEach, expect, test } from 'bun:test'
import { ObjectId } from 'mongodb'

import { useDb } from '@/lib/test/doubles/db'
import { portabilityDb } from '@/lib/test/runtime-portability-db'
import { withPublicBotsOn } from '@/mexerica/public-bots-test-support'

import { setBotPublic } from './bot-membership'
import { listChannelAgents } from './channel-agents'
import { agentConversations } from './shared'

import type * as dbActual from '@/lib/db'

withPublicBotsOn()

let memory = portabilityDb()

useDb({ db: (() => memory) as unknown as typeof dbActual.db })

async function seed(sessionId: string, extra: Record<string, unknown> = {}) {
  await agentConversations().insertOne({
    _id: sessionId as never,
    sessionId,
    userId: 'owner',
    teamId: 'team',
    title: sessionId,
    firstMessage: '',
    messageCount: 0,
    createdAt: new Date(),
    lastActiveAt: new Date(),
    ...extra,
  })
}

const visibility = async (sessionId: string) =>
  (await agentConversations().findOne({ sessionId }))?.public

beforeEach(async () => {
  memory = portabilityDb()
  await seed('bot', { avatar: '07-ada' })
  await seed('task')
})

test('only its owner makes a Bot public or private again', async () => {
  expect(await setBotPublic('bot', 'owner', 'team', true)).toEqual([])
  expect(await visibility('bot')).toBe(true)
  expect(await setBotPublic('bot', 'someone-else', 'team', false)).toBe(false)
  expect(await setBotPublic('bot', 'owner', 'other-team', false)).toBe(false)
  expect(await visibility('bot')).toBe(true)
  expect(await setBotPublic('bot', 'owner', 'team', false)).toEqual([])
  expect(await visibility('bot')).toBeUndefined()
})

test('made private, a Bot leaves the group chats its owner is not in (#5683)', async () => {
  const chat = {
    kind: 'channel',
    agentSessionIds: ['bot', 'other'],
    guestAgentIds: ['bot'],
    guestSpans: [{ agentSessionId: 'bot', from: new Date(0) }],
    leadAgentSessionId: 'bot',
  }

  await setBotPublic('bot', 'owner', 'team', true)
  await seed('mate-group', { ...chat, userId: 'mate', group: true })
  await seed('shared-group', { ...chat, userId: 'mate', group: true, participantIds: ['owner'] })
  await seed('own-group', { ...chat, group: true })
  await seed('mate-dm', { ...chat, userId: 'mate' })
  await setBotPublic('bot', 'owner', 'team', false)

  const left = await agentConversations().findOne({ sessionId: 'mate-group' })

  expect(left?.agentSessionIds).toEqual(['other'])
  expect(left?.guestAgentIds).toEqual([])
  // Its owner reads what was posted while it was there, and nothing after.
  expect(left?.guestSpans?.[0]?.to).toBeInstanceOf(Date)
  expect(left?.leadAgentSessionId).toBeUndefined()
  for (const kept of ['shared-group', 'own-group', 'mate-dm'])
    expect((await agentConversations().findOne({ sessionId: kept }))?.agentSessionIds).toEqual([
      'bot',
      'other',
    ])
})

test('made private, a Bot returns the chats it left, for the caller to tell its running turn', async () => {
  const chat = { kind: 'channel', agentSessionIds: ['bot'], guestAgentIds: ['bot'] }

  await setBotPublic('bot', 'owner', 'team', true)
  await seed('mate-group', { ...chat, userId: 'mate', group: true })
  await seed('own-group', { ...chat, group: true })
  const left = await setBotPublic('bot', 'owner', 'team', false)

  expect(left && left.map((one) => one.sessionId)).toEqual(['mate-group'])
})

test('a Task has nothing to make public', async () => {
  expect(await setBotPublic('task', 'owner', 'team', true)).toBe(false)
  expect(await visibility('task')).toBeUndefined()
})

test('private guests stay clearly inactive with their owner or in a direct chat, never for an owned Bot', async () => {
  const chat = { kind: 'channel', userId: 'mate', agentSessionIds: ['bot'], guestAgentIds: ['bot'] }

  await setBotPublic('bot', 'owner', 'team', true)
  await seed('shared-group', { ...chat, participantIds: ['owner'], group: true })
  await seed('mate-dm', chat)
  await seed('owned', { ...chat, group: true, guestAgentIds: [] })
  const list = async (sessionId: string) =>
    listChannelAgents((await agentConversations().findOne({ sessionId }))!)

  expect((await list('mate-dm'))[0]?.inactiveGuest).toBeUndefined()
  await setBotPublic('bot', 'owner', 'team', false)
  for (const id of ['shared-group', 'mate-dm'])
    expect((await list(id))[0]?.inactiveGuest).toBe(true)
  expect((await list('owned'))[0]?.inactiveGuest).toBeUndefined()
  await setBotPublic('bot', 'owner', 'team', true)
  expect((await list('shared-group'))[0]?.inactiveGuest).toBeUndefined()
})

test('a Bot in a group carries its owner name to disambiguate duplicate titles', async () => {
  const id = new ObjectId()

  memory.rows('users').push({ _id: id, name: 'Olive' })
  await seed('owned-bot', { userId: id.toHexString(), avatar: '07-ada' })
  await seed('group', { kind: 'channel', group: true, agentSessionIds: ['owned-bot'] })
  const agents = await listChannelAgents(
    (await agentConversations().findOne({ sessionId: 'group' }))!,
  )

  expect(agents[0]?.ownerName).toBe('Olive')
})
