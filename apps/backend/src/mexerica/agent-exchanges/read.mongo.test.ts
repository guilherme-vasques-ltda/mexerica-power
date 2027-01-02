// The exchange between two conversations, read from what a real server keeps.
// Runs when TEST_MONGODB_URI is set, with MONGODB_URI pointing at the same server.
import { afterAll, beforeAll, describe, expect, test } from 'bun:test'
import { ObjectId } from 'mongodb'

import { removeTestTeam, seedActiveTeam } from '@/lib/test/team-membership-fixture'
import { agentConversations, agentMessages } from '@/lib/agent/db/shared'
import { closeDb, connectDb } from '@/lib/db'

import { readAgentExchange } from './read'
import { undeliveredMark } from './undelivered-mark'

const sessions: string[] = []
const scope = { userId: new ObjectId().toHexString(), teamId: new ObjectId().toHexString() }
let index = 0

async function conversation(title: string, extra: Record<string, unknown> = {}) {
  const sessionId = new ObjectId().toHexString()

  sessions.push(sessionId)
  await agentConversations().insertOne({
    sessionId,
    userId: scope.userId,
    teamId: scope.teamId,
    title,
    createdAt: new Date(),
    updatedAt: new Date(),
    ...extra,
  } as never)

  return sessionId
}

function store(sessionId: string, message: Record<string, unknown>) {
  index += 1

  return agentMessages().insertOne({
    sessionId,
    userId: scope.userId,
    index,
    createdAt: new Date(Date.UTC(2026, 11, 1, 0, index)),
    updatedAt: new Date(),
    ...message,
  } as never)
}

const received = (at: string, from: string, messageId: string, text: string, minute: number) =>
  store(at, {
    messageId,
    role: 'user',
    parts: [{ type: 'text', text }],
    metadata: {
      version: 1,
      source: 'agent.thread',
      sourceSessionId: from,
      sender: { type: 'agent', id: from, displayName: 'Atendente' },
      sentAt: new Date(Date.UTC(2026, 11, 1, 0, minute)).toISOString(),
    },
  })

const sent = (at: string, to: string, messageId: string, prompt: string) =>
  store(at, {
    messageId: `reply-${messageId}`,
    role: 'assistant',
    parts: [
      { type: 'text', text: 'conversa vizinha que não entra' },
      {
        type: 'tool-send_message_to_thread',
        state: 'output-available',
        input: { threadId: to, prompt },
        output: JSON.stringify({ status: 'queued', threadId: to, messageId }),
      },
    ],
  })

describe.skipIf(!process.env.TEST_MONGODB_URI)('the messages between two Agents', () => {
  let a: string
  let b: string
  let c: string

  beforeAll(async () => {
    await connectDb()
    await seedActiveTeam(scope.teamId, scope.userId)
    // Three participants, two of them with the same name.
    a = await conversation('Atendente')
    b = await conversation('Atendente')
    c = await conversation('Estoque')
    await store(a, { messageId: 'segredo', role: 'user', parts: [{ type: 'text', text: 'x' }] })
    await sent(a, b, 'm1', 'Quantas camisetas há?')
    await received(b, a, 'm1', 'Quantas camisetas há?', 1)
    await received(a, b, 'm2', 'Doze.', 30)
    await sent(a, b, 'm3', 'Reserve duas.')
    await sent(a, b, 'm4', 'Avise o cliente.')
    await store(a, {
      messageId: 'notice',
      role: 'user',
      parts: [{ type: 'text', text: 'Your message did not run' }],
      metadata: { ...undeliveredMark('did not run: offline', 'm4') },
    })
    await sent(a, c, 'm5', 'Para o estoque.')
    await received(c, a, 'm5', 'Para o estoque.', 2)
  })

  afterAll(async () => {
    await agentMessages().deleteMany({ sessionId: { $in: sessions } })
    await agentConversations().deleteMany({ sessionId: { $in: sessions } })
    await removeTestTeam(scope.teamId)
    await closeDb()
  })

  test('shows only the pair, each message once, with what is proven', async () => {
    const exchange = await readAgentExchange(scope, a, b)

    expect(
      Object.fromEntries(
        exchange!.entries.map((e) => [e.messageId, [e.state, e.from === a ? 'ida' : 'volta']]),
      ),
    ).toEqual({
      m1: ['delivered', 'ida'],
      m2: ['delivered', 'volta'],
      m3: ['unconfirmed', 'ida'],
      m4: ['undelivered', 'ida'],
    })
    expect(exchange!.entries).toHaveLength(4)
    expect(exchange?.entries.find((e) => e.messageId === 'm1')?.at).toMatchObject({
      sessionId: b,
      messageId: 'm1',
    })
    expect(JSON.stringify(exchange)).not.toContain('vizinha')
    expect(JSON.stringify(exchange)).not.toContain('estoque')
  })

  test('another person, another team or one side out of reach read nothing', async () => {
    expect(await readAgentExchange({ ...scope, userId: 'colega' }, a, b)).toBeNull()
    expect(await readAgentExchange({ ...scope, teamId: 'agencia' }, a, b)).toBeNull()
    expect(await readAgentExchange(scope, a, a)).toBeNull()
    await agentConversations().updateOne({ sessionId: b }, { $set: { userId: 'outra' } })
    expect(await readAgentExchange(scope, a, b)).toBeNull()
    await agentConversations().updateOne({ sessionId: b }, { $set: { userId: scope.userId } })
    await agentConversations().updateOne(
      { sessionId: b },
      { $set: { mexericaProjectId: new ObjectId().toHexString() } },
    )
    expect(await readAgentExchange(scope, a, b)).toBeNull()
  })
})
