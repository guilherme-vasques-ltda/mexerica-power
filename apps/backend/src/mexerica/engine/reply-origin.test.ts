import { beforeEach, expect, test } from 'bun:test'

import { useDb } from '@/lib/test/doubles/db'

import { captureReplyOrigin, privateReplyOrigin } from './reply-origin'
import { ENGINE } from './report'

import type { AgentConversation } from '@/lib/agent/db/shared'

const writes: { where: object; update: object }[] = []
let signedIn = true

useDb({
  db: () => ({
    collection: () => ({
      updateOne: async (where: object, update: object) => {
        writes.push({ where, update })
      },
      findOne: async () => (signedIn ? { _id: 'signed-in' } : null),
    }),
  }),
})

beforeEach(() => {
  writes.length = 0
  signedIn = true
})

const identity = { teamId: 'team', userId: 'person' }
const origin = { runtimeId: 'runtime', model: 'current', managed: false, botSessionId: 'bot' }
const ctx = { ...identity, sessionId: 'bot', locale: 'en', callerTurnKey: 'turn', turnKey: 'turn' }
const grant = { turn: 'turn', runtime: origin.runtimeId, channels: ['chat'] }
const endpoint = {
  runtimeId: origin.runtimeId,
  provider: ENGINE,
  engineKind: 'card',
  url: '',
  authKey: '',
} as const
const turn = {
  ...identity,
  endpoint,
  turnKey: grant.turn,
  turnOrigin: 'trigger' as const,
  conversationId: ctx.sessionId,
}
const client = {
  getSessionConfigOptions: async (id: string) => ({
    configOptions: [{ name: 'Model', id: 'model', currentValue: `${id}-default`, options: [] }],
  }),
}

test('takes an unselected model from the active session and billing from the verified engine profile', async () => {
  await captureReplyOrigin(
    { ...turn, endpoint: { ...endpoint, engineKind: 'managed' } },
    'native',
    undefined,
    client,
  )
  expect(writes).toHaveLength(1)
  expect(writes[0]).toMatchObject({
    where: {
      ...identity,
      sessionId: ctx.sessionId,
      runtimeId: origin.runtimeId,
      agentRuntime: ENGINE,
      'claudeCodePreviewContext.activeTurnKey': 'turn',
    },
    update: {
      $set: {
        'claudeCodePreviewContext.replyOrigin': {
          ...origin,
          model: 'native-default',
          managed: true,
        },
      },
    },
  })
})

test('an unavailable session default, another actor and public search leave no model to spend', async () => {
  await captureReplyOrigin(turn, 'native', undefined, {
    getSessionConfigOptions: async () => ({ configOptions: [] }),
  })
  await captureReplyOrigin(
    { ...turn, conversationOwnerUserId: 'other' },
    'native',
    'picked',
    client,
  )
  await captureReplyOrigin({ ...turn, publicSearchRevision: 'search' }, 'native', 'picked', client)
  await captureReplyOrigin(
    { ...turn, endpoint: { ...endpoint, engineKind: undefined } },
    'native',
    'picked',
    client,
  )
  expect(writes).toHaveLength(0)
})

const base = {
  ...identity,
  title: '',
  createdAt: new Date(),
  lastActiveAt: new Date(),
  firstMessage: '',
  messageCount: 1,
}
const bot = {
  ...base,
  sessionId: ctx.sessionId,
  runtimeId: origin.runtimeId,
  agentRuntime: ENGINE,
  claudeCodePreviewContext: {
    activeTurnKey: grant.turn,
    activeTurnOrigin: 'trigger',
    notebookSource: { messageId: 'post', channelId: 'chat', streamId: 'stream' },
    replyOrigin: origin,
  },
} satisfies AgentConversation
const chat = {
  ...base,
  sessionId: 'chat',
  kind: 'channel',
  agentSessionIds: [bot.sessionId],
  generalAccess: 'none',
} satisfies AgentConversation

test('links the signed-in private turn only, never a different destination, turn or script', async () => {
  expect(await privateReplyOrigin(ctx, grant, bot, chat)).toEqual(origin)
  expect(await privateReplyOrigin(ctx, grant, { ...bot, runtimeId: 'other' }, chat)).toBeUndefined()
  expect(
    await privateReplyOrigin({ ...ctx, callerTurnKey: 'old' }, grant, bot, chat),
  ).toBeUndefined()
  expect(await privateReplyOrigin(ctx, grant, bot, { ...chat, group: true })).toBeUndefined()
  expect(await privateReplyOrigin(ctx, { ...grant, publicSearch: true }, bot, chat)).toBeUndefined()
  expect(
    await privateReplyOrigin(ctx, { ...grant, channels: ['other'] }, bot, chat),
  ).toBeUndefined()
  signedIn = false
  expect(await privateReplyOrigin(ctx, grant, bot, chat)).toBeUndefined()
})

test('on Pi only a key the person connected is remembered, never Mexerica AI or a subscription', async () => {
  const pi = {
    ...turn,
    endpoint: { runtimeId: 'runtime', provider: 'pi' as const, url: '', authKey: '' },
  }

  for (const model of ['mexerica-ai/fast', 'anthropic/claude'])
    await captureReplyOrigin(pi, 'native', model, client)
  expect(writes).toEqual([])
  await captureReplyOrigin(pi, 'native', 'key-openai-ab12cd/gpt', client)
  expect(writes).toHaveLength(1)
  expect(writes[0]?.where).toMatchObject({ agentRuntime: 'pi' })
})
