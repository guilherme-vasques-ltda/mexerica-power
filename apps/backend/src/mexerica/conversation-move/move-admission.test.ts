// MEP-1018: the RAM limit holds on the move every caller shares, a person's, a Task's
// (update_thread goes through moveConversationRuntime) and an automatic fallback's, and a refused
// move leaves the conversation as it was.
import { beforeEach, expect, test } from 'bun:test'

import { moveConversationRuntime } from '@/lib/claude-code-preview/conversation-runtime-move'
import { fallBackBeforeTurn } from '@/lib/claude-code-preview/runtime-fallback'
import { AppError } from '@/lib/errors'
import { useAgentRunStore } from '@/lib/test/doubles/agent-run-store'
import { useConversationChatRoute } from '@/lib/test/doubles/conversation-chat-route'
import { useDb } from '@/lib/test/doubles/db'
import { useMachineMemoryAdmission } from '@/lib/test/doubles/machine-memory-admission'
import { useModels } from '@/lib/test/doubles/models'
import { useRedis } from '@/lib/test/doubles/redis'
import { useRuntimeCatalog } from '@/lib/test/doubles/runtime-catalog'
import { useRuntimeModels } from '@/lib/test/doubles/runtime-models'
import { portabilityDb } from '@/lib/test/runtime-portability-db'

import { MACHINE_MEMORY_FULL } from '../machine-memory/limit'

import type { RuntimeInstance } from '@/lib/claude-code-preview/runtime-instances'
import type { AgentConversation } from '@/lib/agent/db/shared'

let memory = portabilityDb()
let conversation: AgentConversation
let full: Set<string>
const checked: string[] = []

const instance = (id: string): RuntimeInstance => ({
  id,
  provider: 'claude-code',
  label: id,
  status: 'active',
  kind: 'development',
  createdAt: '',
})

useDb({ db: () => memory })
useRedis({ redisEnabled: () => true })
useAgentRunStore({
  getActiveAgentRunForSession: async () => null,
  reserveActiveAgentRunForSession: async () => async () => {},
})
useConversationChatRoute({ resolveConversationChatRuntime: async () => ({}) })
// The team's fallback chain: old, then crowded, then roomy.
useModels({
  teamRuntimeFallbacks: () => ({
    find: () => ({
      toArray: async () => [
        { runtimeId: 'old', fallbackRuntimeId: 'crowded' },
        { runtimeId: 'crowded', fallbackRuntimeId: 'roomy' },
      ],
    }),
  }),
})
useRuntimeModels({
  runtimeModelCatalog: async () => ({ models: [], controls: { effort: [], fast: [] } }),
})
useRuntimeCatalog({
  requireRuntimeInstance: async (_teamId: string, runtimeId: string) => instance(runtimeId),
  developmentRuntimeEndpoint: () => ({ runtimeId: 'roomy', url: 'wss://roomy/acp', authKey: 'k' }),
  listRuntimeInstances: async () => [instance('old'), instance('crowded'), instance('roomy')],
  listRuntimeQuotas: async () => [
    { runtimeId: 'old', available: true, windows: [{ usedPercent: 99, resetsAt: null }] },
  ],
})
useMachineMemoryAdmission({
  assertMachineMemoryRoom: async (runtimeId?: string) => {
    checked.push(runtimeId ?? '')
    if (runtimeId && full.has(runtimeId))
      throw new AppError(409, 'runtime_not_accepting_message', 'Machine memory is full', {
        reason: MACHINE_MEMORY_FULL,
        percent: 95,
        limit: 90,
        runtimeId,
      })
  },
})

beforeEach(() => {
  memory = portabilityDb()
  full = new Set(['crowded'])
  checked.length = 0
  conversation = {
    sessionId: 'conversation',
    userId: 'owner',
    teamId: '000000000000000000000001',
    title: 'Keep title',
    firstMessage: 'Keep history',
    messageCount: 3,
    createdAt: new Date(),
    lastActiveAt: new Date(),
    agentRuntime: 'claude-code',
    runtimeId: 'old',
    runtimeLabel: 'old',
    claudeCodePreview: { runtimeUrl: 'wss://old/acp', openabSessionId: 'native-old' },
    workspace: { kind: 'folder', path: '/Users/dev/project', runtimeId: 'old' },
  }
  memory.rows('agent_conversations').push(conversation)
})

const unchanged = () => {
  expect(conversation.runtimeId).toBe('old')
  expect(conversation.claudeCodePreview?.openabSessionId).toBe('native-old')
  expect(conversation.runtimeOperation).toBeUndefined()
  expect(conversation.runtimeMigration).toBeUndefined()
  expect(conversation.workspace?.runtimeId).toBe('old')
}

test('a move onto a machine above its RAM limit is refused and changes nothing', async () => {
  const refused = await moveConversationRuntime({ ...conversation }, 'crowded', 'owner', {
    workspace: { kind: 'folder', path: '/Users/dev/project', runtimeId: 'crowded' },
  }).catch((error: unknown) => error)

  expect(refused).toBeInstanceOf(AppError)
  expect((refused as AppError).code).toBe('runtime_not_accepting_message')
  expect((refused as AppError).details).toMatchObject({ reason: MACHINE_MEMORY_FULL })
  expect(checked).toEqual(['crowded'])
  unchanged()
})

test('the same destination is no move, so nothing is checked', async () => {
  full.add('old')
  await moveConversationRuntime({ ...conversation }, 'old', 'owner')
  expect(checked).toEqual([])
  unchanged()
})

test('a destination with room takes the conversation and the folder it has', async () => {
  await moveConversationRuntime({ ...conversation }, 'roomy', 'owner', {
    workspace: { kind: 'folder', path: '/Users/dev/project', runtimeId: 'roomy' },
  })
  expect(checked).toEqual(['roomy'])
  expect(conversation.runtimeId).toBe('roomy')
  expect(conversation.workspace).toEqual({
    kind: 'folder',
    path: '/Users/dev/project',
    runtimeId: 'roomy',
  })
})

test('an automatic fallback passes over a full machine and changes nothing', async () => {
  full.add('roomy')
  const moved = await fallBackBeforeTurn({ ...conversation }, 'owner')

  expect(moved.runtimeId).toBe('old')
  expect(checked).toEqual(['crowded', 'roomy'])
  unchanged()
})

test('an automatic fallback goes on to a machine with room', async () => {
  await fallBackBeforeTurn({ ...conversation }, 'owner')
  expect(checked).toEqual(['crowded', 'roomy'])
  expect(conversation.runtimeId).toBe('roomy')
})
