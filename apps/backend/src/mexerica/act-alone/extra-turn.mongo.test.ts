// The turn Mexerica opens by itself when a Task ends without a written answer never acts alone, even
// right after a turn that could. Through whole chat turns against a real MongoDB; the model's answer
// and the runtime's state are made up. Runs when TEST_MONGODB_URI is set, with MONGODB_URI pointing
// at the same server.
// The barrel first, so the routes/agent cycle initializes in production order.
import '@/routes/agent'

import { randomUUID } from 'node:crypto'

import { afterAll, beforeAll, describe, expect, spyOn, test } from 'bun:test'
import { ObjectId } from 'mongodb'

import { config } from '@/config'
import { setSessionBypass } from '@/lib/agent/auto-mode/store'
import { agentConversations, agentMessages } from '@/lib/agent/db/shared'
import { createMessageMetadata } from '@/lib/agent/message-attribution'
import * as runStore from '@/lib/agent/run-store'
import { resolvePreviewToolContext } from '@/lib/claude-code-preview/preview-tool-context-resolve'
import * as execution from '@/lib/claude-code-preview/session-execution-state'
import { closeDb, connectDb, db } from '@/lib/db'
import { teams, users } from '@/lib/identity/shared'
import { useClaudeCodePreviewRuntime } from '@/lib/test/doubles/claude-code-preview-runtime'

import { ALONE_KINDS } from './kinds'
import { mayActAlone } from './policy'

import type { runClaudeCodePreviewPrompt } from '@/lib/claude-code-preview/agent-chat-runtime'
import type { PreviewChatTurnArgs } from '@/routes/agent/chat-preview-run'

type Prompt = Parameters<typeof runClaudeCodePreviewPrompt>[0]

const owner = new ObjectId()
const team = new ObjectId()
const scope = { teamId: team.toHexString(), userId: owner.toHexString() }
const sessionId = randomUUID()
const endpoint = { url: 'wss://runtime.invalid/acp', authKey: 'k', provider: 'claude-code' }
const seen: { alone: boolean[]; undo?: boolean; human?: boolean }[] = []
let toolName = ''

useClaudeCodePreviewRuntime({
  runClaudeCodePreviewPrompt: async (prompt: Prompt) => {
    const first = seen.length === 0
    const call = {
      kind: 'tool',
      toolCallId: 'a',
      title: toolName,
      acpCall: { tool: toolName },
    }

    if (first) {
      prompt.onAgentUpdate?.({ ...call, status: 'pending' } as never)
      prompt.onAgentUpdate?.({ ...call, status: 'completed' } as never)
      await Bun.sleep(100)
    }
    const ctx = await resolvePreviewToolContext({ ...scope, sessionId })
    const alone = await Promise.all(ALONE_KINDS.map((kind) => mayActAlone(ctx, kind)))

    seen.push({ alone, undo: ctx.actionUndo, human: ctx.turnHuman })
    if (!first) prompt.onTextDelta('Pronto.')

    return { stopReason: 'end_turn' }
  },
  cancelPreviewConversationSession: () => true,
  resolveConversationChatRuntime: () =>
    Promise.resolve({ runtime: 'claude-code', endpoint } as never),
})

const { runClaudeCodePreviewChatTurn } = await import('@/routes/agent/chat-preview-turn')
const { agentRuns, createAgentRun } = await import('@/routes/agent/run-registry')

/** The person asks, the turn uses `name` and ends without writing anything. */
async function endInSilence(name: string) {
  const id = randomUUID()
  const text = 'Troque o telefone da Ana'
  const message = {
    role: 'user' as const,
    metadata: await createMessageMetadata(scope.userId, 'nuphos'),
    parts: [{ type: 'text' as const, text }],
  }
  const run = createAgentRun(scope.userId, sessionId, `stream-${id}`, {
    requestId: `request-${id}`,
    userId: scope.userId,
    sessionId,
    streamId: `stream-${id}`,
    route: '/agent/chat',
    method: 'POST',
  })
  const now = new Date()

  toolName = name
  seen.length = 0
  agentRuns.set(run.key, run)
  await agentMessages().insertOne({
    ...message,
    sessionId,
    userId: scope.userId,
    index: await agentMessages().countDocuments({ sessionId }),
    messageId: id,
    createdAt: now,
    updatedAt: now,
  } as never)
  await agentConversations().updateOne({ sessionId }, { $inc: { messageCount: 1 } })
  await runClaudeCodePreviewChatTurn({
    run,
    sessionId,
    ...scope,
    actorUserId: scope.userId,
    origin: 'user',
    humanTurn: true,
    signedIn: true,
    actionUndo: true,
    messages: [{ ...message, id }],
    firstMessage: text,
    locale: 'pt-BR',
    endpoint,
  } as PreviewChatTurnArgs)
  agentRuns.delete(run.key)
}

describe.skipIf(!process.env.TEST_MONGODB_URI)('the extra turn of a Task left unanswered', () => {
  const savedDb = config.mongoDb
  const channels = spyOn(runStore, 'knownRunChannels').mockResolvedValue([])
  const state = spyOn(execution, 'conversationExecutionState').mockResolvedValue({
    state: 'idle',
  } as never)

  beforeAll(async () => {
    if (config.mongoUri !== process.env.TEST_MONGODB_URI)
      throw new Error('Use an isolated test database')
    await closeDb()
    Object.assign(config, { mongoDb: `nuphos_test_alone_extra_${team.toHexString()}` })
    await connectDb()
    const now = new Date()

    await users().insertOne({
      _id: owner,
      email: `${owner.toHexString()}@exemplo.invalid`,
      createdAt: now,
    } as never)
    await teams().insertOne({
      _id: team,
      name: 'Equipe fictícia',
      ownerID: owner,
      createdAt: now,
      members: [{ userId: owner, role: 'MEMBER', joinedAt: now }],
    } as never)
    await agentConversations().insertOne({
      sessionId,
      ...scope,
      title: 'Vendas',
      messageCount: 0,
      generalAccess: 'none',
      metadata: { locale: 'pt-BR' },
      createdAt: now,
      lastActiveAt: now,
    } as never)
    await setSessionBypass(sessionId, scope.userId, true)
  })
  afterAll(async () => {
    channels.mockRestore()
    state.mockRestore()
    await db().dropDatabase()
    await closeDb()
    Object.assign(config, { mongoDb: savedDb })
  })

  for (const [name, could] of [
    ['mcp__nuphos-tools__personal_notes_find', true],
    ['WebFetch', false],
  ] as const)
    test(`after ${name}: it asks for every kind`, async () => {
      await endInSilence(name)
      for (let i = 0; i < 100 && seen.length < 2; i++) await Bun.sleep(100)
      expect(seen).toEqual([
        { alone: ALONE_KINDS.map(() => could), undo: true, human: true },
        { alone: ALONE_KINDS.map(() => false), undo: undefined, human: undefined },
      ])
      await Bun.sleep(500)
      expect(seen).toHaveLength(2)
    })
})
