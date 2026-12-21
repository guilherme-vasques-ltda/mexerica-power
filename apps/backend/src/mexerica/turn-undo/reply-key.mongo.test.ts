// The round key a turn stores, against a real server (MEP-1488): whatever a client, the agent or a
// chosen stream id tries, each key lands on its own run's reply and on no other message.
// Runs when TEST_MONGODB_URI is set, with MONGODB_URI pointing at the same server.
import '@/routes/agent'

import { afterAll, beforeAll, describe, expect, test } from 'bun:test'
import { ObjectId } from 'mongodb'

import { getConversationMessages } from '@/lib/agent/db/conversations'
import { setupAgentIndexes } from '@/lib/agent/db/events'
import { agentConversations, agentMessages } from '@/lib/agent/db/shared'
import { closeDb, connectDb } from '@/lib/db'
import { finishPreviewTurn } from '@/routes/agent/chat-preview-finish'

import { TURN_PART, runTurnKey } from './reply-key'

import type { AgentRun } from '@/routes/agent/types'
import type { UIMessage } from 'ai'

const SESSION = new ObjectId().toHexString()
const OWNER = new ObjectId().toHexString()
const runOf = (streamId: string) =>
  ({
    streamId,
    trace: { requestId: 'chosen' },
    abortController: new AbortController(),
  }) as unknown as AgentRun
const said = (id: string, parts: unknown[] = [{ type: 'text', text: id }]) =>
  ({ id, role: 'user', parts }) as UIMessage

async function finish(run: AgentRun, messages: UIMessage[], orderedParts?: UIMessage['parts']) {
  const frames: Record<string, unknown>[] = []

  await finishPreviewTurn({
    run,
    sessionId: SESSION,
    teamId: 'team-1',
    userId: OWNER,
    messages,
    firstMessage: 'go',
    locale: 'en-US',
    provider: 'claude-code',
    requestId: 'chosen',
    text: 'Done.',
    reasoning: '',
    ...(orderedParts ? { orderedParts } : {}),
    toolSteps: [],
    finalStepStart: 0,
    steered: [],
    memory: null,
    emit: (frame) => frames.push(frame),
  })

  return frames
}

/** Every stored message that carries a round key, with the keys it carries. */
async function keysStored() {
  const stored = await getConversationMessages(SESSION, OWNER)

  return stored.flatMap((message) => {
    const keys = (message.parts as { type?: string; data?: { turnKey?: string } }[])
      .filter((part) => part.type === TURN_PART)
      .map((part) => part.data?.turnKey)

    return keys.length ? [{ id: message.messageId, keys }] : []
  })
}

describe.skipIf(!process.env.TEST_MONGODB_URI)('the round key on MongoDB', () => {
  beforeAll(async () => {
    await connectDb()
    await setupAgentIndexes()
    await agentConversations().insertOne({
      sessionId: SESSION,
      userId: OWNER,
      teamId: 'team-1',
      title: 'Bot',
      messageCount: 0,
      createdAt: new Date(),
      updatedAt: new Date(),
    } as never)
  })

  afterAll(async () => {
    await agentMessages().deleteMany({ sessionId: SESSION })
    await agentConversations().deleteMany({ sessionId: SESSION })
    await closeDb()
  })

  test('each key lands once, on its own run’s reply, whatever comes from outside', async () => {
    const honest = runOf('stream-1')
    const k1 = runTurnKey(honest)

    await finish(honest, [said('m1')])
    expect(await keysStored()).toEqual([{ id: 'stream-1', keys: [k1] }])

    // A client sends the first key on its own messages, and the agent writes it in its reply.
    const second = runOf('stream-2')
    const k2 = runTurnKey(second)
    const forged = { type: TURN_PART, data: { turnKey: k1 } }

    await finish(second, [said('m2', [{ type: 'text', text: 'again' }, forged])], [
      { type: 'text', text: 'Done.' },
      forged,
    ] as UIMessage['parts'])
    expect(await keysStored()).toEqual([
      { id: 'stream-1', keys: [k1] },
      { id: 'stream-2', keys: [k2] },
    ])

    // A run on a stream id a stored reply already has: it stores nothing on that reply.
    const reused = runOf('stream-1')
    const k3 = runTurnKey(reused)

    await finish(reused, [said('m3')])
    // A run whose honest end never came: its key is never stored.
    const lost = runOf('stream-lost')
    const k4 = runTurnKey(lost)

    await finish(runOf('stream-5'), [said('m5')])
    const stored = await keysStored()

    expect(stored).toEqual([
      { id: 'stream-1', keys: [k1] },
      { id: 'stream-2', keys: [k2] },
    ])
    expect(JSON.stringify(stored)).not.toContain(k3)
    expect(JSON.stringify(stored)).not.toContain(k4)
  })

  test('the stored copy the turn sends back carries the key of its reply only', async () => {
    const run = runOf('stream-6')
    const key = runTurnKey(run)
    const frames = await finish(run, [said('m6')])
    const tail = frames.find((frame) => frame.type === 'atlas-transcript-tail') as {
      messages: { id: string; parts: { type: string; data?: unknown }[] }[]
    }
    const carrying = tail.messages.filter((message) =>
      message.parts.some((part) => part.type === TURN_PART),
    )

    expect(carrying.map((message) => message.id)).toEqual(['stream-6'])
    expect(carrying[0]?.parts.at(-1)).toEqual({ type: TURN_PART, data: { turnKey: key } })
  })
})
