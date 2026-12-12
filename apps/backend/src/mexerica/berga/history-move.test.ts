// The native runtime move, run on BERGA's chat: it is reused as is, and a
// switch across providers keeps the identity, the open questions and the
// transcript count, leaving no session behind for the next prompt to resume.
import { beforeEach, expect, test } from 'bun:test'

import { moveConversationRuntime } from '@/lib/claude-code-preview/conversation-runtime-move'
import { useAgentRunStore } from '@/lib/test/doubles/agent-run-store'
import { useDb } from '@/lib/test/doubles/db'
import { usePendingQueue } from '@/lib/test/doubles/pending-queue'
import { useRedis } from '@/lib/test/doubles/redis'
import { useRunCancel } from '@/lib/test/doubles/run-cancel'
import { useRuntimeCatalog } from '@/lib/test/doubles/runtime-catalog'
import { useRuntimeModels } from '@/lib/test/doubles/runtime-models'
import { useRuntimeRegistry } from '@/lib/test/doubles/runtime-registry'
import { portabilityDb } from '@/lib/test/runtime-portability-db'

import type { AgentConversation } from '@/lib/agent/db/shared'
import type { RuntimeInstance } from '@/lib/claude-code-preview/runtime-instances'

let memory = portabilityDb()
let target: RuntimeInstance
let conversation: AgentConversation

useDb({ db: () => memory })
useRedis({ redisEnabled: () => true })
const released = () => Promise.resolve()

useAgentRunStore({
  getActiveAgentRunForSession: () => Promise.resolve(null),
  reserveActiveAgentRunForSession: () => Promise.resolve(released),
})
useRunCancel({ stopConversationTurn: () => Promise.resolve('requested' as const) })
usePendingQueue({ hasQueuedTranscriptMessage: () => Promise.resolve(false) })
useRuntimeModels({
  runtimeModelCatalog: () => Promise.resolve({ models: [{ id: 'default', name: 'default' }] }),
})
useRuntimeCatalog({
  requireRuntimeInstance: () => Promise.resolve(target),
  developmentRuntimeEndpoint(): undefined {
    // Only the registered team runtimes participate in this move.
  },
})
useRuntimeRegistry({
  resolveTeamRuntimeEndpoints: () =>
    Promise.resolve([{ runtimeId: target.id, url: `wss://${target.id}/acp`, authKey: 'private' }]),
})

beforeEach(() => {
  memory = portabilityDb()
  conversation = {
    sessionId: 'berga-chat',
    userId: 'owner',
    teamId: 'team',
    title: 'BERGA',
    firstMessage: 'Prepare the board report',
    messageCount: 120,
    createdAt: new Date(),
    lastActiveAt: new Date(),
    metadata: { source: 'agent.berga' },
    agentRuntime: 'claude-code',
    runtimeId: 'claude',
    runtimeLabel: 'Claude',
    claudeCodePreview: { runtimeUrl: 'wss://claude/acp', openabSessionId: 'native-claude' },
    inputRequests: [
      {
        id: 'card-send',
        category: 'approval',
        question: 'May I send it?',
        askedAt: new Date(),
        status: 'open',
      },
    ],
  }
  memory.rows('agent_conversations').push(conversation)
})

test('Claude → Codex → Antigravity → Claude keeps BERGA, its questions and its whole transcript', async () => {
  const hops = [
    { id: 'codex', provider: 'codex' },
    { id: 'antigravity', provider: 'antigravity' },
    { id: 'claude', provider: 'claude-code' },
  ] as const

  for (const hop of hops) {
    target = {
      id: hop.id,
      provider: hop.provider,
      label: hop.id,
      status: 'active',
      kind: 'external',
      createdAt: '',
    }
    await moveConversationRuntime({ ...conversation }, hop.id, 'owner')

    expect(conversation).toMatchObject({
      sessionId: 'berga-chat',
      userId: 'owner',
      teamId: 'team',
      metadata: { source: 'agent.berga' },
      messageCount: 120,
      runtimeId: hop.id,
      agentRuntime: hop.provider,
    })
    expect(conversation.parentSessionId).toBeUndefined()
    expect(conversation.inputRequests?.map((request) => request.id)).toEqual(['card-send'])
    // No session survives a move: the next prompt opens one with the history preamble.
    expect(conversation.claudeCodePreview).toBeUndefined()
  }
  expect(conversation.runtimeMigration).toMatchObject({
    fromRuntimeId: 'antigravity',
    toRuntimeId: 'claude',
  })
})

test('only the owner moves BERGA’s chat', async () => {
  target = {
    id: 'codex',
    provider: 'codex',
    label: 'codex',
    status: 'active',
    kind: 'external',
    createdAt: '',
  }

  await expect(
    moveConversationRuntime({ ...conversation }, 'codex', 'teammate'),
  ).rejects.toMatchObject({
    code: 'conversation_read_only',
  })
  expect(conversation.runtimeId).toBe('claude')
})
