// The server's turn code calls the care of open Vault items in a few single lines (MEP-3040). Each
// test here fails when its line is gone: nothing else would say so.
import '@/routes/agent'

import { expect, test } from 'bun:test'
import { ObjectId } from 'mongodb'

import { steerConversationRuntime } from '@/lib/claude-code-preview/session-execution-state'
import { useConversationChatRoute } from '@/lib/test/doubles/conversation-chat-route'
import { useDb } from '@/lib/test/doubles/db'
import { useRedis } from '@/lib/test/doubles/redis'
import { useVaultOpeningsTurn } from '@/lib/test/doubles/vault-openings-turn'
import { portabilityDb } from '@/lib/test/runtime-portability-db'
import { previewTurnAccess } from '@/routes/agent/chat-preview-access'
import { preparePreviewTurn } from '@/routes/agent/chat-preview-prepare'
import { createAgentRun } from '@/routes/agent/run-registry'

import type { AgentConversation } from '@/lib/agent/db'
import type { MessageMetadata } from '@/lib/agent/message-metadata'
import type { PreparedPreviewTurn } from '@/routes/agent/chat-preview-prepare'
import type { PreviewChatTurnArgs } from '@/routes/agent/chat-preview-turn'

const memory = portabilityDb()
const teamId = new ObjectId().toHexString()
const sessionId = crypto.randomUUID()
const mac = { userId: 'owner', deviceId: 'mac' }
const endpoint = {
  url: 'wss://runtime.invalid/acp',
  authKey: 'k',
  provider: 'claude-code' as const,
}
const stopped = new Error('stopped by the Vault')

useDb({ db: () => memory })
useRedis({ withRedis: () => Promise.resolve(null) })
useConversationChatRoute({
  resolveConversationChatRuntime: () => Promise.resolve({ runtime: 'claude-code', endpoint }),
})
const vault = useVaultOpeningsTurn({})

memory.rows('agent_conversations').push({ sessionId, userId: 'owner', teamId, title: 'Vault' })

const turnArgs = () =>
  ({
    run: createAgentRun('owner', sessionId, crypto.randomUUID()),
    sessionId,
    teamId,
    userId: 'owner',
    actorUserId: 'teammate',
    origin: 'user',
    messages: [{ id: 'm1', role: 'user', parts: [{ type: 'text', text: 'go' }] }],
    firstMessage: 'go',
    locale: 'pt-BR',
    endpoint: { ...endpoint, local: mac },
  }) as unknown as PreviewChatTurnArgs

test('a turn asks the Vault before its Agent gets any access', async () => {
  const asked: unknown[][] = []
  let released = 0

  vault({
    beforeVaultTurn: (...args) => {
      asked.push(args)

      return Promise.reject(stopped)
    },
  })
  const prepared = {
    accessOptions: {},
    carried: [],
    clearActiveTurn: () => Promise.resolve(),
  } as unknown as PreparedPreviewTurn

  await expect(
    previewTurnAccess(turnArgs(), prepared, () => {
      released += 1
    }),
  ).rejects.toBe(stopped)
  expect(asked).toEqual([
    [
      { userId: 'teammate', conversationOwnerUserId: 'owner', teamId, sessionId, locale: 'pt-BR' },
      mac,
    ],
  ])
  expect(released).toBe(1)
})

test('a message that joins the running turn asks the Vault first', async () => {
  const asked: unknown[][] = []
  const conversation = {
    sessionId,
    teamId,
    userId: 'owner',
    claudeCodePreview: { openabSessionId: 'native', runtimeUrl: endpoint.url },
  } as unknown as AgentConversation
  const metadata = { sender: { type: 'user', id: 'teammate' } } as unknown as MessageMetadata

  vault({
    beforeVaultSteer: (...args) => {
      asked.push(args)

      return Promise.reject(stopped)
    },
  })
  await expect(
    steerConversationRuntime(
      conversation,
      { text: 'and this', userId: 'teammate', metadata },
      'm2',
    ),
  ).rejects.toBe(stopped)
  expect(asked).toEqual([[conversation, metadata]])
})

test('a turn that ends tells the Vault, and one handed to another server does not', async () => {
  const ended: unknown[][] = []

  vault({
    endVaultTurn: (...args) => {
      ended.push(args)

      return Promise.resolve()
    },
  })
  const handed = await preparePreviewTurn(turnArgs(), 'turn-handed')

  await handed.clearActiveTurn({ preserveHandoff: true })
  expect(ended).toEqual([])
  const prepared = await preparePreviewTurn(turnArgs(), 'turn-ended')

  await prepared.clearActiveTurn()
  expect(ended).toEqual([[sessionId, 'turn-ended']])
})
