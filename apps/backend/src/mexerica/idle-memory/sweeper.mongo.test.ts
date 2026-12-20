// Modified by Guilherme Vasques Ltda for Mexerica. See NOTICE.
import { afterAll, beforeAll, describe, expect, test } from 'bun:test'
import { ObjectId } from 'mongodb'

import { appendTranscriptMessages } from '@/lib/agent/db'
import { agentConversations, agentMessages } from '@/lib/agent/db/shared'
import { closeDb, connectDb } from '@/lib/db'
import { finishApprovalWait, registerApprovalCard } from '@/mexerica/decision-cards/store'

import { createIdleReplay } from './replay'
import { conversationIdle, relieveIdleRun } from './sweeper'

import type { AgentRun } from '@/routes/agent/types'

const scope = { userId: new ObjectId().toHexString(), sessionId: new ObjectId().toHexString() }
const teamId = new ObjectId().toHexString()
const cutoff = Date.now() - 15 * 60_000
const say = (id: string, role: 'user' | 'assistant', text: string) => ({
  id,
  role,
  parts: [{ type: 'text', text }],
})

describe.skipIf(!process.env.TEST_MONGODB_URI)('idle replay with a saved conversation', () => {
  beforeAll(async () => {
    await connectDb()
  })

  afterAll(async () => {
    await agentMessages().deleteMany(scope)
    await agentConversations().deleteMany(scope)
    await closeDb()
  })

  test('preserves messages and the session across cooling and the next turn', async () => {
    const assistantText = 'Resposta fictícia 🍊 '.repeat(1200)
    const append = (messages: ReturnType<typeof say>[]) =>
      appendTranscriptMessages({
        ...scope,
        teamId,
        agentRuntime: 'claude-code',
        title: 'Tarefa fictícia',
        firstMessage: 'Pergunta fictícia',
        messages,
      })
    const read = async () =>
      (await agentMessages().find(scope).sort({ index: 1 }).toArray()).map((m) => m.parts)

    await append([
      say('first', 'user', 'Pergunta fictícia'),
      say('reply', 'assistant', assistantText),
    ])
    const before = await read()

    expect(await conversationIdle(scope, cutoff)).toBe(false)
    await agentConversations().updateOne(scope, {
      $set: {
        lastActiveAt: new Date(cutoff),
        inputRequests: [
          {
            id: 'approval',
            category: 'approval',
            status: 'open',
            question: 'Pode?',
            askedAt: new Date(),
          },
        ],
      },
    })
    expect(await conversationIdle(scope, cutoff)).toBe(false)
    await agentConversations().updateOne(scope, {
      $unset: { inputRequests: '' },
      $set: { 'runtimeOperation.expiresAt': new Date(Date.now() + 60_000) },
    })
    expect(await conversationIdle(scope, cutoff)).toBe(false)
    await agentConversations().updateOne(scope, {
      $unset: { runtimeOperation: '' },
      $set: { 'claudeCodePreviewContext.activeTurnKey': 'turn' },
    })
    expect(await conversationIdle(scope, cutoff)).toBe(false)
    await agentConversations().updateOne(scope, {
      $unset: { 'claudeCodePreviewContext.activeTurnKey': '' },
    })
    const wait = { ...scope, waitId: 'permission' }

    await registerApprovalCard({
      ...wait,
      kind: 'agent-permission',
      createdAt: Date.now(),
      approvalCard: { toolName: 'test', chatClosable: true },
    })
    expect(await conversationIdle(scope, cutoff)).toBe(false)
    await finishApprovalWait(wait, 'finished')
    expect(await conversationIdle(scope, cutoff)).toBe(true)
    const idleReplay = createIdleReplay()
    const frame = `data: ${JSON.stringify({ type: 'text', text: assistantText })}\n\n`

    idleReplay.read().push(frame)
    idleReplay.persisted = true
    const run: AgentRun = {
      ...scope,
      key: `${scope.userId}:reply`,
      streamId: 'reply',
      createdAt: cutoff,
      lastFrameAt: cutoff,
      lastAccessAt: cutoff,
      done: true,
      abortController: new AbortController(),
      subscribers: new Set(),
      releaseOwnership: () => undefined,
      idleReplay,
      get frames() {
        return idleReplay.read()
      },
    }
    const result = await relieveIdleRun(run, cutoff, {
      idle: conversationIdle,
      clear: () => Promise.resolve(true),
      current: () => true,
    })

    expect(result?.estimatedBytes).toBeGreaterThan(10_000)
    expect(run.frames).toEqual([frame])
    expect(await read()).toEqual(before)
    await append([say('next', 'user', 'Vou continuar na mesma conversa')])
    expect(await read()).toEqual([
      ...before,
      say('next', 'user', 'Vou continuar na mesma conversa').parts,
    ])
    expect(await agentConversations().countDocuments(scope)).toBe(1)
  })
})
