import { afterEach, beforeEach, expect, test } from 'bun:test'

import { clearPendingUserMessages } from '@/lib/agent/pending-messages'
import { createAgentThread } from '@/lib/agent/thread-bridge'
import { installTurnRunner, resetTurnRunner } from '@/lib/agent/turn-runner'
import { AppError } from '@/lib/errors'
import { useAgentDb } from '@/lib/test/doubles/agent-db'
import { useArchiveCleanup } from '@/lib/test/doubles/archive-cleanup'
import { useConversationChatRoute } from '@/lib/test/doubles/conversation-chat-route'
import { useDb } from '@/lib/test/doubles/db'
import { useIdentity } from '@/lib/test/doubles/identity'
import { useRuntimeCatalog } from '@/lib/test/doubles/runtime-catalog'
import { useSessionConfig } from '@/lib/test/doubles/session-config'

import type { WorkRequest } from './contract'
import type { AgentConversation } from '@/lib/agent/db'

const actor = { userId: 'owner', teamId: 'team', sessionId: 'source', locale: 'en-US' }
const source = {
  ...actor,
  title: 'Source',
  firstMessage: 'Original',
  messageCount: 1,
  createdAt: new Date(),
  lastActiveAt: new Date(),
  agentRuntime: 'codex',
  runtimeId: 'runtime-1',
  runtimeLabel: 'Codex',
  initialSessionConfig: { model: 'model-large-1', effort: 'high' },
} as AgentConversation
const threads: string[] = []
const archived: string[] = []
let request: WorkRequest | undefined
/** What the thread's agent offers; effort levels differ from one model to the next. */
let offered: Record<string, string[]>
let broken: Error | undefined

beforeEach(() => {
  request = undefined
  broken = undefined
  archived.length = 0
  offered = { model: ['model-large-1', 'model-small-1'], effort: ['high'], fast: [] }
  installTurnRunner({ claimAgentRunOrEnqueue: async () => ({ mode: 'queued' }) })
})
afterEach(async () => {
  resetTurnRunner()
  for (const id of threads.splice(0)) await clearPendingUserMessages('owner', id)
})

const conversations = {
  findOne: async () => source,
  updateOne: async (_filter: unknown, update: { $set?: { mexericaWorkRequest?: WorkRequest } }) => {
    request = update.$set?.mexericaWorkRequest ?? request
  },
}

useDb({
  db: () => ({
    collection: (name: string) => ({
      updateOne: async () => {},
      findOne: async () => null,
      ...(name === 'agent_conversations' ? conversations : {}),
    }),
  }),
})
useAgentDb({
  getConversationBySessionId: async (id) =>
    id === 'source' ? source : { ...source, sessionId: id },
  upsertConversationShell: async (data) => {
    threads.push(data.sessionId)

    return { isNew: true }
  },
  setConversationArchived: async (id) => {
    archived.push(id)

    return { sessionIds: [id] }
  },
  agentConversations: () => conversations,
  recordAgentEvent: () => {},
})
useArchiveCleanup({ cleanUpArchived: async () => {} })
useConversationChatRoute({
  resolveConversationChatRuntime: async () => ({ runtime: 'claude-code' }),
})
useIdentity({ getTeamMembership: async () => ({ role: 'MEMBER' }) })
useRuntimeCatalog({
  listRuntimeInstances: async () => [
    {
      id: 'runtime-2',
      provider: 'codex',
      label: 'Other',
      status: 'active',
      kind: 'development',
      createdAt: '',
    },
  ],
})
useSessionConfig({
  conversationSessionConfig: async (_conversation, selection) => {
    if (selection && broken) throw broken
    const options = Object.entries(offered).map(([kind, values]) => ({
      id: kind,
      name: kind,
      kind: kind as 'model',
      currentValue: selection?.configId === kind ? selection.value : '',
      options: values.map((value) => ({ value, name: value })),
    }))

    if (selection && !offered[selection.configId]?.includes(selection.value))
      throw new AppError(400, 'invalid_runtime_config', 'no longer available')

    return { status: 'ready', options }
  },
})

test('everything inherited is recorded as inherited, with no warning', async () => {
  const receipt = await createAgentThread(actor, 'Work', 'Task')

  expect(receipt).not.toHaveProperty('warning')
  expect(request).toMatchObject({
    agentChosen: false,
    runtimeLabel: 'Codex',
    model: { value: 'model-large-1', source: 'inherited', applied: true },
    effort: { value: 'high', source: 'inherited', applied: true },
  })
})

test('a refused inherited setting is recorded and told to the delegating agent', async () => {
  offered = { model: ['model-large-1'], effort: ['low'], fast: [] }
  const receipt = await createAgentThread(actor, 'Work', 'Task')

  expect(receipt).toMatchObject({
    status: 'queued',
    notApplied: [{ setting: 'effort', value: 'high' }],
    warning: expect.stringContaining('effort "high"'),
  })
  expect(request?.effort).toEqual({ value: 'high', source: 'inherited', applied: false })
  expect(request?.model?.applied).toBe(true)
  expect(archived).toEqual([])
})

test('a passing failure while inheriting is recorded as not applied and never stops the work', async () => {
  broken = new AppError(409, 'runtime_unavailable', 'The conversation’s agent is unavailable.')

  await expect(createAgentThread(actor, 'Work', 'Task')).resolves.toMatchObject({
    status: 'queued',
    warning: expect.stringContaining('could not be applied'),
  })
  expect(request?.model).toEqual({ value: 'model-large-1', source: 'inherited', applied: false })
  expect(archived).toEqual([])
})

test('a setting with no list of choices is not said to be missing from the agent', async () => {
  offered = { model: ['model-large-1'], effort: [], fast: [] }
  const receipt = (await createAgentThread(actor, 'Work', 'Task')) as { warning: string }

  expect(receipt.warning).toBe(
    'effort "high" could not be applied, so the thread runs with that agent\'s default instead.',
  )
})

test('an explicit choice is recorded as chosen', async () => {
  await createAgentThread(actor, 'Work', 'Task', { runtimeId: 'runtime-2', model: 'model-small-1' })

  expect(request).toMatchObject({
    agentChosen: true,
    runtimeLabel: 'Other',
    model: { value: 'model-small-1', source: 'chosen', applied: true },
  })
  expect(request).not.toHaveProperty('effort')
})

test('an explicit choice not on offer is refused with the choices, and nothing is recorded', async () => {
  await expect(createAgentThread(actor, 'Work', 'Task', { model: 'model-gone-1' })).rejects.toThrow(
    'is not offered',
  )
  expect(request).toBeUndefined()
  expect(archived).toEqual(threads)
})
