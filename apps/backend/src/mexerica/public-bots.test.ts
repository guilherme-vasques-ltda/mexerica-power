import { afterEach, beforeEach, expect, test } from 'bun:test'

import { mayAddChannelAgent } from '@/lib/agent/db/bot-guests'
import { setBotPublic } from '@/lib/agent/db/bot-membership'
import { agentConversations } from '@/lib/agent/db/shared'
import { useDb } from '@/lib/test/doubles/db'
import { portabilityDb } from '@/lib/test/runtime-portability-db'

import { isPublicBot, publicBotsEnabled } from './public-bots'

import type * as dbActual from '@/lib/db'

let memory = portabilityDb()

useDb({ db: (() => memory) as unknown as typeof dbActual.db })

const saved = process.env.MEXERICA_PUBLIC_BOTS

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
    avatar: 'codaba',
    ...extra,
  })
}

beforeEach(async () => {
  memory = portabilityDb()
  delete process.env.MEXERICA_PUBLIC_BOTS
  await seed('bot')
})

afterEach(() => {
  if (saved === undefined) delete process.env.MEXERICA_PUBLIC_BOTS
  else process.env.MEXERICA_PUBLIC_BOTS = saved
})

test('public Bots are off unless the server turns them on', () => {
  expect(publicBotsEnabled()).toBe(false)
  expect(isPublicBot({ public: true })).toBe(false)
  process.env.MEXERICA_PUBLIC_BOTS = 'true'
  expect(isPublicBot({ public: true })).toBe(true)
  expect(isPublicBot({})).toBe(false)
})

test('off, its owner cannot make a Bot public, and can still make it private', async () => {
  await expect(setBotPublic('bot', 'owner', 'team', true)).rejects.toMatchObject({
    code: 'public_bots_disabled',
  })
  expect((await agentConversations().findOne({ sessionId: 'bot' }))?.public).toBeUndefined()
  expect(await setBotPublic('bot', 'owner', 'team', false)).toBe(true)
})

test('off, a Bot marked public earlier is added only by its owner', async () => {
  await agentConversations().updateOne({ sessionId: 'bot' }, { $set: { public: true } })

  expect(await mayAddChannelAgent('bot', 'owner', 'team')).toBe(true)
  expect(await mayAddChannelAgent('bot', 'mate', 'team')).toBe(false)
})
