import { afterEach, beforeEach, expect, test } from 'bun:test'

import { config } from '@/config'
import { mayAddChannelAgent } from '@/lib/agent/db/bot-guests'
import { setBotPublic } from '@/lib/agent/db/bot-membership'
import { agentConversations } from '@/lib/agent/db/shared'
import { useDb } from '@/lib/test/doubles/db'
import { portabilityDb } from '@/lib/test/runtime-portability-db'

import { isPublicBot, publicBotsEnabled } from './public-bots'

import type * as dbActual from '@/lib/db'

let memory = portabilityDb()

useDb({ db: (() => memory) as unknown as typeof dbActual.db })

const saved = config.mexericaPublicBots.enabled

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
  config.mexericaPublicBots.enabled = false
  await seed('bot')
})

afterEach(() => {
  config.mexericaPublicBots.enabled = saved
})

test('a Bot is public only while the server has public Bots on', () => {
  expect(publicBotsEnabled()).toBe(false)
  expect(isPublicBot({ public: true })).toBe(false)
  config.mexericaPublicBots.enabled = true
  expect(isPublicBot({ public: true })).toBe(true)
  expect(isPublicBot({})).toBe(false)
})

test('off, its owner cannot make a Bot public, and can still make it private', async () => {
  await expect(setBotPublic('bot', 'owner', 'team', true)).rejects.toMatchObject({
    code: 'public_bots_disabled',
  })
  expect((await agentConversations().findOne({ sessionId: 'bot' }))?.public).toBeUndefined()
  // Making it private returns the chats it left (none here), not a boolean.
  expect(await setBotPublic('bot', 'owner', 'team', false)).toEqual([])
})

test('off, a Bot marked public earlier is added only by its owner', async () => {
  await agentConversations().updateOne({ sessionId: 'bot' }, { $set: { public: true } })

  expect(await mayAddChannelAgent('bot', 'owner', 'team')).toBe(true)
  expect(await mayAddChannelAgent('bot', 'mate', 'team')).toBe(false)
})
