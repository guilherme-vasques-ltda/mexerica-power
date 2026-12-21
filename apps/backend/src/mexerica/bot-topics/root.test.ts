import { expect, test } from 'bun:test'

import { conversationAccess, readableByFilter } from '@/lib/agent/db/access'
import { isShareable } from '@/lib/agent/db/shareable'
import { OPENAB_PROVIDERS } from '@/lib/claude-code-preview/runtime-provider'

import { isBotTopicRoot } from './root'

import type { AgentConversation } from '@/lib/agent/db/shared'

const owner = { userId: 'owner', teamId: 'team' }
const now = new Date(0)
const bot = {
  ...owner,
  sessionId: 'bot',
  title: 'Example Bot',
  avatar: 'avatar',
  generalAccess: 'none',
  agentRuntime: 'codex',
  createdAt: now,
  lastActiveAt: now,
  firstMessage: '',
  messageCount: 0,
} as const satisfies AgentConversation

test('only an owned, expressly private, ordinary Bot with an agent can start topics', () => {
  expect(isBotTopicRoot(bot, owner)).toBe(true)
  expect(isBotTopicRoot(bot, { ...owner, userId: 'other' })).toBe(false)
  expect(isBotTopicRoot(bot, { ...owner, teamId: 'other-team' })).toBe(false)
  for (const changes of [
    { avatar: undefined },
    { agentRuntime: undefined },
    { agentRuntime: 'mexerica-engine' },
    { generalAccess: undefined },
    { generalAccess: 'view' },
    { public: true },
    { archivedAt: now },
    { kind: 'channel' },
    { group: true },
    { external: 'slack' },
    { externalBotDirectLink: 'bridge' },
    { externalBotPrivateRoom: true },
    { metadata: { source: 'agent.berga' } },
    { metadata: { source: 'discord.agent' } },
    { parentSessionId: 'parent' },
    { webhookId: 'hook' },
    { originChannelIds: ['room'] },
    { botTopicOf: 'bot' },
    { botToBot: true },
    { managerIds: ['manager'] },
    { agentSessionIds: ['another-bot'] },
    { participantIds: ['other'] },
  ] as const) {
    expect(isBotTopicRoot({ ...bot, ...changes } as AgentConversation, owner)).toBe(false)
  }
})

test('all supported OpenAB providers keep the same eligibility', () => {
  for (const agentRuntime of OPENAB_PROVIDERS)
    expect(isBotTopicRoot({ ...bot, agentRuntime }, owner)).toBe(true)
})

test('a topic rejects grants even if stale fields claim it was shared', () => {
  const topic = {
    ...bot,
    avatar: undefined,
    botTopicOf: 'bot',
    sessionId: 'topic',
    generalAccess: 'view',
    participantIds: ['teammate'],
  } as const

  const row = { ...topic, participantIds: [...topic.participantIds] }

  expect(conversationAccess(row, 'owner')).toBe('owner')
  expect(conversationAccess(row, 'teammate', true)).toBeNull()
  expect(isShareable(row)).toBe(false)
  expect(readableByFilter('teammate').$or[1]).toMatchObject({ botTopicOf: { $exists: false } })
})
