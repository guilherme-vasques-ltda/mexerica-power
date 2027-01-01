import { afterEach, beforeEach, expect, spyOn, test } from 'bun:test'

import { agentConversations } from '@/lib/agent/db/shared'
import { OpenAbAcpClient } from '@/lib/claude-code-preview/openab-acp-client'
import { OpenAbRpcError } from '@/lib/claude-code-preview/openab-acp-errors'
import { applyPendingSessionConfig } from '@/lib/claude-code-preview/own-session-config'
import { useConversationChatRoute } from '@/lib/test/doubles/conversation-chat-route'
import { useDb } from '@/lib/test/doubles/db'
import { useRuntimeModels } from '@/lib/test/doubles/runtime-models'
import { portabilityDb } from '@/lib/test/runtime-portability-db'

import { pickSessionConfig } from './late-pick'
import { keepPickMadeWhileOpening } from './opening-pick'

import type { QueuedAttachment } from '@/lib/claude-code-preview/session-config-record'

const TEAM = '64b000000000000000000001'
const PICK = { configId: 'model', value: 'opencode/new-free' }
const BY = { actorId: 'viewer', via: 'picker' } as const
const memory = portabilityDb()
const models = ['opencode/big-pickle', 'opencode/new-free']
const reported = (currentValue: string) => [
  {
    id: 'model',
    name: 'Model',
    category: 'model',
    currentValue,
    options: models.map((value) => ({ value, name: value })),
  },
]

useDb({ db: () => memory })
useRuntimeModels({
  runtimeModelCatalog: async () => ({
    models: models.map((id) => ({ id, name: id })),
    controls: { modelId: models[0], effort: [], fast: [] },
  }),
})
useConversationChatRoute({
  resolveConversationChatRuntime: async () =>
    ({ endpoint: { url: 'ws://runtime', authKey: 'fixture' } }) as never,
})

const attached = () => ({
  openabSessionId: 'live',
  runtimeUrl: 'ws://runtime',
  runtimeDefaults: {},
})
const stored = async () => (await agentConversations().findOne({ sessionId: 'chat' }))!
const pending = async () =>
  ((await stored()).claudeCodePreview as QueuedAttachment | undefined)?.pendingSessionConfig

async function conversation(fields: object) {
  await agentConversations().deleteMany({})
  await agentConversations().insertOne({
    sessionId: 'chat',
    userId: 'owner',
    teamId: TEAM,
    runtimeId: 'runtime',
    title: 'Chat',
    firstMessage: '',
    messageCount: 0,
    createdAt: new Date(),
    lastActiveAt: new Date(),
    ...fields,
  } as never)

  return await stored()
}

let refusal: OpenAbRpcError
let connect: ReturnType<typeof spyOn>

beforeEach(() => {
  refusal = new OpenAbRpcError('The session could not be started', -32004)
  connect = spyOn(OpenAbAcpClient, 'connect').mockImplementation((() =>
    Promise.resolve({
      initialize: async () => ({}),
      close: () => {},
      getSessionConfigOptions: () => Promise.reject(refusal),
    })) as never)
})
afterEach(() => connect.mockRestore())

test('a model picked while the session cannot take it applies before the next prompt', async () => {
  for (const code of [-32004, -32005]) {
    refusal = new OpenAbRpcError('unavailable', code)
    const state = await pickSessionConfig(
      await conversation({ claudeCodePreview: attached() }),
      PICK,
      BY,
    )

    expect(state.options[0]?.currentValue).toBe(PICK.value)
    expect(await pending()).toEqual({ model: PICK.value })
  }
  const written: string[] = []

  await applyPendingSessionConfig(
    {
      getSessionConfigOptions: async () => ({ configOptions: reported('') }),
      setSessionConfigOption: async (_id, _configId, value) => {
        written.push(value)

        return { configOptions: reported(value) }
      },
    },
    'chat',
    TEAM,
    (await stored()).claudeCodePreview!,
    BY,
  )
  expect(written).toEqual([PICK.value])
  expect(await pending()).toEqual({})
})

test('a queued model never blocks a prompt whose session is not running', async () => {
  const { claudeCodePreview } = await conversation({
    claudeCodePreview: { ...attached(), pendingSessionConfig: { model: PICK.value } },
  })
  const applied = await applyPendingSessionConfig(
    {
      getSessionConfigOptions: () => Promise.reject(refusal),
      setSessionConfigOption: () => Promise.reject(new Error('must not write')),
    },
    'chat',
    TEAM,
    claudeCodePreview!,
    BY,
  )

  expect(applied.pendingSessionConfig).toEqual({ model: PICK.value })
  expect(await pending()).toEqual({ model: PICK.value })
})

test('a model picked just as the first session opens is not lost', async () => {
  const before = await conversation({})

  // The session opened after the request read the conversation.
  await conversation({ claudeCodePreview: attached() })
  await pickSessionConfig(before, PICK, BY)
  expect(await pending()).toEqual({ model: PICK.value })

  // The pick was saved after the session read the settings it started with.
  await conversation({
    initialSessionConfig: { model: PICK.value },
    claudeCodePreview: attached(),
  })
  await keepPickMadeWhileOpening('chat', TEAM, undefined)
  expect(await pending()).toEqual({ model: PICK.value })
})

test('a session that started on the saved settings queues nothing', async () => {
  await conversation({
    initialSessionConfig: { model: PICK.value },
    claudeCodePreview: attached(),
  })
  await keepPickMadeWhileOpening('chat', TEAM, { model: PICK.value })
  expect(await pending()).toBeUndefined()
})

test('a model the agent does not offer is still refused', async () => {
  await expect(
    pickSessionConfig(
      await conversation({ claudeCodePreview: attached() }),
      { configId: 'model', value: 'gone' },
      BY,
    ),
  ).rejects.toThrow('is not offered')
  expect(await pending()).toBeUndefined()
})
