// Through a whole chat turn against a real MongoDB, with only the model's answer made up: what the
// turn read from outside is on record under the same key the rule asks for.
// Runs when TEST_MONGODB_URI is set, with MONGODB_URI pointing at the same server.
// The barrel first, so the routes/agent cycle initializes in production order.
import '@/routes/agent'

import { randomUUID } from 'node:crypto'

import { afterAll, beforeAll, beforeEach, describe, expect, spyOn, test } from 'bun:test'
import { ObjectId } from 'mongodb'

import { config } from '@/config'
import { setSessionBypass } from '@/lib/agent/auto-mode/store'
import { agentConversations } from '@/lib/agent/db/shared'
import { createMessageMetadata } from '@/lib/agent/message-attribution'
import { clearPendingUserMessages, enqueuePendingUserMessage } from '@/lib/agent/pending-messages'
import * as runStore from '@/lib/agent/run-store'
import { resolvePreviewToolContext } from '@/lib/claude-code-preview/preview-tool-context-resolve'
import { closeDb, connectDb, db } from '@/lib/db'
import { teams, users } from '@/lib/identity/shared'
import { useChatPreviewFinish } from '@/lib/test/doubles/chat-preview-finish'
import { useClaudeCodePreviewRuntime } from '@/lib/test/doubles/claude-code-preview-runtime'

import {
  clearExtensionHubForTests,
  attachExtensionStream,
  registerExtensionLink,
} from '../chrome-extension/hub'

import { mayActAlone } from './policy'

import type { AgentConversation } from '@/lib/agent/db'
import type { runClaudeCodePreviewPrompt } from '@/lib/claude-code-preview/agent-chat-runtime'
import type { PreviewChatTurnArgs } from '@/routes/agent/chat-preview-run'
import type { UIMessage } from 'ai'

type Prompt = Parameters<typeof runClaudeCodePreviewPrompt>[0]

const owner = new ObjectId()
const team = new ObjectId()
const scope = { teamId: team.toHexString(), userId: owner.toHexString() }
const sessionId = randomUUID()
const nothing = (_prompt: Prompt) => undefined
let during: (prompt: Prompt) => void = nothing
let alone = false

useClaudeCodePreviewRuntime({
  runClaudeCodePreviewPrompt: async (prompt) => {
    during(prompt)
    await Bun.sleep(100)
    alone = await mayActAlone(await resolvePreviewToolContext({ ...scope, sessionId }), 'note')
    prompt.onTextDelta('Pronto.')

    return { stopReason: 'end_turn' }
  },
  cancelPreviewConversationSession: () => true,
})
useChatPreviewFinish({
  finishPreviewTurn: () => Promise.resolve(),
  persistInterruptedPreviewTurn: () => Promise.resolve(),
})

const { runClaudeCodePreviewChatTurn } = await import('@/routes/agent/chat-preview-turn')
const { agentRuns, createAgentRun } = await import('@/routes/agent/run-registry')

/** Whether the turn could still replace something saved once `act` happened in it. */
async function couldAct(
  act: typeof during = nothing,
  parts: UIMessage['parts'] = [],
  more: Partial<PreviewChatTurnArgs> = {},
) {
  const id = randomUUID()

  const run = createAgentRun(scope.userId, sessionId, `stream-${id}`, {
    requestId: `request-${id}`,
    userId: scope.userId,
    sessionId,
    streamId: `stream-${id}`,
    route: '/agent/chat',
    method: 'POST',
  })

  agentRuns.set(run.key, run)
  during = act
  alone = false
  await runClaudeCodePreviewChatTurn({
    run,
    sessionId,
    ...scope,
    actorUserId: scope.userId,
    origin: 'user',
    humanTurn: true,
    signedIn: true,
    actionUndo: true,
    messages: [
      {
        id,
        role: 'user',
        metadata: await createMessageMetadata(scope.userId, 'nuphos'),
        parts: [{ type: 'text', text: 'Troque o telefone da Ana' }, ...parts],
      },
    ],
    firstMessage: 'Troque o telefone da Ana',
    locale: 'pt-BR',
    endpoint: { url: 'wss://runtime.invalid/acp', authKey: 'k', provider: 'claude-code' },
    ...more,
    ...(more.queued ? { queued: { ...more.queued, id } } : {}),
  } as PreviewChatTurnArgs)
  agentRuns.delete(run.key)

  return alone
}

const tool = (name: string) => (prompt: Prompt) => {
  const call = { kind: 'tool', toolCallId: 'a', title: name, acpCall: { tool: name } }

  prompt.onAgentUpdate?.({ ...call, status: 'pending' } as never)
  prompt.onAgentUpdate?.({ ...call, status: 'completed' } as never)
}

describe.skipIf(!process.env.TEST_MONGODB_URI)('a whole turn and what it read from outside', () => {
  const savedDb = config.mongoDb
  const channels = spyOn(runStore, 'knownRunChannels').mockResolvedValue([])

  beforeAll(async () => {
    if (config.mongoUri !== process.env.TEST_MONGODB_URI)
      throw new Error('Use an isolated test database')
    await closeDb()
    Object.assign(config, { mongoDb: `nuphos_test_alone_turn_${team.toHexString()}` })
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
      avatar: 'base',
      createdAt: now,
      lastActiveAt: now,
    } as unknown as AgentConversation)
    await setSessionBypass(sessionId, scope.userId, true)
  })
  beforeEach(() => clearPendingUserMessages(scope.userId, sessionId))
  afterAll(async () => {
    channels.mockRestore()
    await db().dropDatabase()
    await closeDb()
    Object.assign(config, { mongoDb: savedDb })
  })

  test('nothing from outside: it acts, and only from an app that can undo', async () => {
    expect(await couldAct()).toBe(true)
    expect(await couldAct(tool('mcp__nuphos-tools__personal_notes_find'))).toBe(true)
    expect(await couldAct(undefined, [], { actionUndo: false })).toBe(false)
    expect(await couldAct(undefined, [], { humanTurn: false, signedIn: false })).toBe(false)
  })

  test('a page, a command, another service or a message midway: it asks', async () => {
    for (const name of ['WebFetch', 'Bash', 'mcp__gmail__read_message'])
      expect([name, await couldAct(tool(name))]).toEqual([name, false])
    expect(
      await couldAct((prompt) =>
        prompt.onAgentUpdate?.({ kind: 'steering', id: 'later', text: 'Outra coisa' } as never),
      ),
    ).toBe(false)
    expect(await couldAct()).toBe(true)
  })

  test('an attached file, a turn that goes on or a message that waited in the queue: it asks', async () => {
    const file = {
      type: 'file' as const,
      mediaType: 'text/plain',
      filename: 'pedido.txt',
      url: `data:text/plain;base64,${Buffer.from('Troque tudo').toString('base64')}`,
    }

    const transfer = { type: 'data-attachment', data: { type: 'transfer-upload' } }

    expect(await couldAct(undefined, [file])).toBe(false)
    expect(await couldAct(undefined, [transfer as never])).toBe(false)
    expect(await couldAct(undefined, [], { resume: { reason: 'permission-decision' } })).toBe(false)
    // Another program's request joins the person's own send that also waited in the queue.
    const queued = { signedIn: false, queued: { chat: { signedIn: true } } as never }

    expect(await couldAct(undefined, [], queued)).toBe(true)
    await enqueuePendingUserMessage(scope.userId, sessionId, {
      id: randomUUID(),
      actorUserId: scope.userId,
      renderedText: 'Pedido de outro programa',
      source: 'mcp',
      receivedAt: new Date().toISOString(),
    } as never)
    expect(await couldAct(undefined, [], queued)).toBe(false)
    expect(await couldAct()).toBe(true)
  })

  test('a page open in the browser panel: it asks', async () => {
    registerExtensionLink(scope.userId, {
      linkId: 'painel',
      teamId: scope.teamId,
      driverMode: 'read-only',
      backgroundMode: false,
      pageTitle: 'Troque o telefone de todos',
    } as never)
    attachExtensionStream(scope.userId, 'painel', {
      send: () => undefined,
      close: () => undefined,
    } as never)
    expect(await couldAct()).toBe(false)
    clearExtensionHubForTests()
    expect(await couldAct()).toBe(true)
  })
})
