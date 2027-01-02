import { randomUUID } from 'node:crypto'

import { afterAll, beforeAll, expect, test } from 'bun:test'

import { agentConversations, agentMessages } from '@/lib/agent/db/shared'
import { closeDb, connectDb } from '@/lib/db'

import { runHandoffAdoption } from '../handoff-admission'

import { endLostTurn, tellIfAgentGone } from './turn-lost'

import type { TeamSession } from '@/lib/claude-code-preview/team-openab-runtime'

const mongo = test.skipIf(!process.env.TEST_MONGODB_URI)
const teamId = `turn-lost-${randomUUID()}`

beforeAll(async () => {
  if (process.env.TEST_MONGODB_URI) await connectDb()
})
afterAll(async () => {
  if (!process.env.TEST_MONGODB_URI) return
  await agentConversations().deleteMany({ teamId })
  await agentMessages().deleteMany({ userId: teamId })
  await closeDb()
})

async function left(context: (turnKey: string) => object) {
  const sessionId = randomUUID()
  const turnKey = randomUUID()

  await agentConversations().insertOne({
    sessionId,
    teamId,
    userId: teamId,
    title: 'Pães da semana',
    firstMessage: 'Pães',
    messageCount: 0,
    createdAt: new Date(),
    lastActiveAt: new Date(),
    claudeCodePreviewContext: context(turnKey),
  })

  return {
    teamId,
    conversationId: sessionId,
    ownerUserId: teamId,
    actorUserId: teamId,
    locale: 'pt-BR',
    at: Date.now(),
    turnKey,
    humanTurn: false,
    abandonedStreamId: 'stream',
  }
}

const notices = async ({ conversationId }: { conversationId: string }) =>
  (await agentMessages().find({ sessionId: conversationId }).toArray()).map((m) => m.messageId)
const context = async ({ conversationId }: { conversationId: string }) =>
  (await agentConversations().findOne({ sessionId: conversationId }))?.claudeCodePreviewContext

mongo('a turn no server takes up is told once, and its chat is free again', async () => {
  for (const named of ['activeTurnKey', 'handedOffTurnKey']) {
    const handoff = await left((turnKey) => ({ [named]: turnKey }))

    await Promise.all([endLostTurn(handoff), endLostTurn(handoff)])
    await endLostTurn(handoff)
    expect(await notices(handoff)).toEqual([`local-turn-disconnect:${handoff.turnKey}`])
    expect(await context(handoff)).not.toHaveProperty(named)
  }
})

mongo('a turn that ended, was followed by another or is with a server is left alone', async () => {
  const cases = [
    () => ({}),
    () => ({ activeTurnKey: 'the next one' }),
    (activeTurnKey: string) => ({
      activeTurnKey,
      handoffAdoptionId: 'elsewhere',
      handoffAdoptionExpiresAt: new Date(Date.now() + 30_000),
    }),
  ]

  for (const one of cases) {
    const handoff = await left(one)
    const before = await context(handoff)

    await endLostTurn(handoff)
    expect(await notices(handoff)).toEqual([])
    expect(await context(handoff)).toEqual(before)
  }
})

mongo('only the last attempt gives a turn up', async () => {
  const handoff = await left((activeTurnKey) => ({ activeTurnKey }))
  const fail = () => Promise.reject(new Error('the computer refused it'))
  const attempt = (attempts: number) =>
    runHandoffAdoption({ ...handoff, attempts }, fail, {
      maxAttempts: 5,
      maxAgeMs: 60_000,
      offlineRetryDelayMs: 1,
      enqueue: () => Promise.resolve(true),
      ack: () => Promise.resolve(),
      gaveUp: endLostTurn,
    })

  await attempt(3)
  expect(await notices(handoff)).toEqual([])
  await attempt(4)
  expect(await notices(handoff)).toHaveLength(1)
})

mongo.each([
  ['its Agent is gone', { state: 'dormant' }, 1],
  ['its Agent opened the chat again without the turn', { state: 'idle' }, 1],
  ['the computer cannot tell', { state: 'unknown', providerState: 'rate_limited' }, 0],
  ['its Agent still runs it', { state: 'active' }, 0],
  ['it had ended', { state: 'idle', lastOutcome: { ok: true } }, 0],
  ['the computer does not say', undefined, 0],
])('a turn taken up on a computer that restarted: %s', async (_case, state, told) => {
  const handoff = await left((activeTurnKey) => ({ activeTurnKey, handoffAdoptionId: 'mine' }))
  const session = {
    teamId,
    conversationId: handoff.conversationId,
    turnKey: handoff.turnKey,
    handoffAdoptionId: 'mine',
    client: {
      getSessionExecutionState: () =>
        state ? Promise.resolve(state) : Promise.reject(new Error('unknown request')),
    },
  } as unknown as TeamSession

  await tellIfAgentGone(session, handoff)
  await Bun.sleep(100)
  expect(await notices(handoff)).toHaveLength(told)
  expect('activeTurnKey' in (await context(handoff))!).toBe(!told)
})
