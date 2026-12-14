import { beforeEach, expect, test } from 'bun:test'
import { ObjectId } from 'mongodb'

import { config } from '@/config'
import { useAgentRunStore } from '@/lib/test/doubles/agent-run-store'
import { useDb } from '@/lib/test/doubles/db'
import { useIdentity } from '@/lib/test/doubles/identity'
import { useRedis } from '@/lib/test/doubles/redis'
import { chatSettingsProblem } from '@/mexerica/chat-settings/card'
import { fakeName, memoryProposalStore } from '@/mexerica/chat-settings/test-doubles'
import { chatSettingsToolModule, PROPOSE_TOOL, READ_TOOL } from '@/mexerica/chat-settings/tools'

import { ENGINE } from './report'
import { useEnabledEngine } from './test-enabled'

import type { PreviewToolContext } from '@/lib/claude-code-preview/preview-tool-context'

useEnabledEngine()

const userId = 'owner'
const sessionId = 'bot'
const teamId = 'workspace'
const channelId = '006adc12-b4ab-4bd0-8a8c-c72bdcdf7f27'
const messageId = 'post'
const streamId = 'stream'
const turnKey = 'turn'
const context = {
  userId,
  sessionId,
  teamId,
  turnKey,
  locale: 'pt',
  agentRuntime: ENGINE,
  turnOrigin: 'trigger' as const,
  engineChannelId: channelId,
}
const bot = {
  _id: new ObjectId(),
  userId,
  teamId,
  sessionId,
  avatar: 'bot',
  title: 'Agent',
  claudeCodePreviewContext: {
    activeTurnKey: turnKey,
    activeTurnOrigin: 'trigger',
    notebookSource: { channelId, messageId, streamId },
  },
}
const room = {
  userId,
  teamId,
  sessionId: channelId,
  generalAccess: 'none',
  kind: 'channel',
  agentSessionIds: [sessionId],
}
const on = { mexericaChatSettings: true }
const now = new Date('2026-01-01')
const input = { setting: 'bot.instructions', value: 'Please answer briefly' }

function state() {
  return {
    signed: true,
    scheduled: false,
    paused: false,
    active: streamId,
    channels: [channelId],
    botId: sessionId,
    store: memoryProposalStore(),
  }
}

let current = state()

beforeEach(() => {
  current = state()
})

useIdentity({ getTeamMembers: async () => [{ id: userId, joinedAt: now }] })
useRedis({ redisEnabled: () => false })
useAgentRunStore({
  getActiveAgentRunForSession: async () => ({
    actorUserId: userId,
    streamId: current.active,
    channelIds: current.channels,
  }),
})

function findOne(name: string, filter: Record<string, unknown>) {
  if (name === 'mexerica_memory_controls') return { paused: current.paused }
  if (name === 'agent_messages') {
    expect(filter).toMatchObject({
      sessionId: channelId,
      messageId,
      signedInPostId: messageId,
      'metadata.sender.id': userId,
      'metadata.cliTokenId': { $exists: false },
      'metadata.unattested': { $exists: false },
    })

    return current.signed ? { _id: new ObjectId() } : null
  }
  if (filter.sessionId === channelId) return room

  return current.scheduled
    ? {
        ...bot,
        claudeCodePreviewContext: {
          ...bot.claudeCodePreviewContext,
          activeScheduledTriggerId: 'schedule',
        },
      }
    : bot
}

useDb({
  db: () => ({
    collection: (name: string) => ({
      findOne: (filter: Record<string, unknown>) => Promise.resolve(findOne(name, filter)),
      distinct: async () => [],
      find: () => ({ toArray: async () => [room], sort: () => ({ toArray: async () => [bot] }) }),
    }),
  }),
})

function handlers(ctx: PreviewToolContext = context) {
  return chatSettingsToolModule(
    {
      store: current.store,
      now: () => now,
      editable: (id) => ({ ...fakeName({ value: 'Old', botId: current.botId }), id }),
    },
    on,
  ).handlers(ctx)
}

async function propose() {
  const result = await handlers()[PROPOSE_TOOL]!(input)

  expect(result.isError).not.toBe(true)
  const { proposalId } = result.structuredContent as { proposalId: string }

  return { category: 'preference', options: ['Save', 'Keep'], mexericaSettings: { proposalId } }
}

test('a verified owner DM can propose only this Bot’s instructions and never applies them', async () => {
  const card = await propose()
  const id = card.mexericaSettings.proposalId

  expect(await chatSettingsProblem(context, card, current.store, on, now)).toBeNull()
  expect(current.store.rows.get(id)).toMatchObject({
    setting: 'bot.instructions',
    status: 'open',
    botId: sessionId,
    forUserId: userId,
    carded: true,
  })
  expect(await chatSettingsProblem(context, card, current.store, on, now)).not.toBeNull()
  expect((await handlers()[READ_TOOL]!({})).isError).toBe(true)
  expect((await handlers()[PROPOSE_TOOL]!({ ...input, setting: 'bot.name' })).isError).toBe(true)
  current.botId = 'other'
  expect((await handlers()[PROPOSE_TOOL]!(input)).isError).toBe(true)
  expect(current.store.rows.size).toBe(1)
})

test('shutdown blocks both new proposals and cards for pending proposals', async () => {
  const card = await propose()

  config.mexericaEngineEnabled = false
  expect((await handlers()[PROPOSE_TOOL]!(input)).isError).toBe(true)
  expect(await chatSettingsProblem(context, card, current.store, on, now)).not.toBeNull()
})

test('automation, stale or mixed turns and absent consent refuse both proposal and card', async () => {
  const card = await propose()

  for (const change of [
    { scheduled: true },
    { signed: false },
    { paused: true },
    { active: 'next' },
    { channels: [channelId, 'other'] },
  ]) {
    const { store } = current

    current = { ...state(), store, ...change }
    expect((await handlers()[PROPOSE_TOOL]!(input)).isError).toBe(true)
    expect(await chatSettingsProblem(context, card, store, on, now)).not.toBeNull()
    expect(store.rows.size).toBe(1)
    expect(store.rows.get(card.mexericaSettings.proposalId)?.carded).toBeUndefined()
  }
})

test('a different owner, missing DM, role or unrelated setting cannot use an engine proposal', async () => {
  const card = await propose()
  const id = card.mexericaSettings.proposalId

  for (const change of [
    { engineChannelId: 'other' },
    { engineChannelId: '' },
    { conversationOwnerUserId: 'other' },
    { agentRuntime: 'pi' },
    { bergaRole: 'leader' as const },
    { turnOrigin: 'user' as const },
    { turnKey: 'next' },
  ]) {
    const ctx = { ...context, ...change }

    expect((await handlers(ctx)[PROPOSE_TOOL]!(input)).isError).toBe(true)
    expect(await chatSettingsProblem(ctx, card, current.store, on, now)).not.toBeNull()
  }
  const row = current.store.rows.get(id)!

  for (const change of [{ botId: 'other' }, { setting: 'bot.name' }, { forUserId: 'other' }]) {
    current.store.rows.set(id, { ...row, ...change })
    expect(await chatSettingsProblem(context, card, current.store, on, now)).not.toBeNull()
  }
})
