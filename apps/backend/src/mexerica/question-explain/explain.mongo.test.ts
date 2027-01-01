import '@/routes/agent'

import { afterAll, beforeAll, beforeEach, describe, expect, test } from 'bun:test'
import { randomBytes, randomUUID } from 'node:crypto'
import { Hono } from 'hono'

import { updateInputRequest } from '@/lib/agent/db/pending-decision'
import { agentConversations } from '@/lib/agent/db/shared'
import { decisionToolModule } from '@/lib/claude-code-preview/preview-tools/decisions'
import { closeDb, connectDb } from '@/lib/db'
import { AppError, errorHandler } from '@/lib/errors'
import { useConversationTurn } from '@/lib/test/doubles/conversation-turn'
import { useIdentity } from '@/lib/test/doubles/identity'
import { serializeConversationDoc } from '@/routes/agent/conversation-doc'
import { agent } from '@/routes/agent/router'

import { EXPLAIN_STALE_MS, EXPLANATIONS_MAX } from './record'
import { EXPLAIN_SENDER } from './request'

import type { InputRequest } from '@/lib/agent/db/pending-decision'
import type { AgentConversation } from '@/lib/agent/db/shared'
import type { PublicExplanation } from './record'

const TEAM = randomBytes(12).toString('hex')
const OWNER = randomBytes(12).toString('hex')
const TEAMMATE = randomBytes(12).toString('hex')
let viewer = OWNER
let agentRun = false
let sessionId = ''
let startFails = false
let status: 'started' | 'queued' = 'started'
let endTurn: () => void = () => {}
const woken: { text: string; answers?: unknown; sender?: string; actor?: string }[] = []

useIdentity({
  authenticateToken: async () => ({ user: { id: viewer }, ...(agentRun ? { agentRun } : {}) }),
  getTeamMembership: async () => ({ role: 'MEMBER' }) as never,
})
useConversationTurn({
  startConversationTurn: async (data, _target, text, _source, metadata) => {
    if (startFails) throw new AppError(429, 'conversation_queue_unavailable', 'Not queued')
    woken.push({
      text,
      answers: data.answers,
      sender: metadata.sender.id,
      actor: data.actorUserId,
    })

    return {
      status,
      run: new Promise<undefined>((resolve) => {
        endTurn = () => resolve(undefined)
      }),
    }
  },
})

const app = new Hono().route('/agent', agent)

app.onError(errorHandler)

const approval: InputRequest = {
  id: 'q1',
  category: 'approval',
  question: 'Publish the new price table?',
  body: 'The new table replaces the current one.',
  options: ['Publish', 'Wait'],
  askedAt: new Date(),
  status: 'open',
}

async function ask(...inputRequests: InputRequest[]) {
  sessionId = randomUUID()
  await agentConversations().insertOne({
    sessionId,
    teamId: TEAM,
    userId: OWNER,
    title: 'Store Bot',
    firstMessage: 'Fixture',
    messageCount: 0,
    createdAt: new Date(),
    lastActiveAt: new Date(),
    generalAccess: 'view',
    participantIds: [TEAMMATE],
    inputRequests,
  } as AgentConversation)
}

const post = (path: string, body: unknown = {}, id = 'q1') =>
  app.request(`/agent/conversations/${sessionId}/decisions/${id}/${path}?teamId=${TEAM}`, {
    method: 'POST',
    headers: { authorization: 'Bearer test-token', 'content-type': 'application/json' },
    body: JSON.stringify(body),
  })
const stored = async () => (await agentConversations().findOne({ sessionId }))!
const question = async () => (await stored()).inputRequests?.find(({ id }) => id === 'q1')
const shown = async () =>
  (
    serializeConversationDoc(await stored()) as {
      inputRequests?: { id: string; explain?: PublicExplanation }[]
    }
  ).inputRequests?.find(({ id }) => id === 'q1')?.explain
const bot = (actor = OWNER) =>
  decisionToolModule({ publish: async () => {} }).handlers({
    userId: actor,
    conversationOwnerUserId: OWNER,
    teamId: TEAM,
    sessionId,
    locale: 'pt-BR',
    localTools: true,
  })
const explain = (explanation = 'It is like changing the prices on the shelf.', actor = OWNER) =>
  bot(actor).update_user_decision!({ label: 'Explain', requestId: 'q1', explanation })

describe.skipIf(!process.env.TEST_MONGODB_URI)('a question asked for in other words', () => {
  beforeAll(connectDb)
  afterAll(async () => {
    await agentConversations().deleteMany({ teamId: TEAM })
    await closeDb()
  })
  beforeEach(async () => {
    viewer = OWNER
    agentRun = false
    startFails = false
    status = 'started'
    woken.length = 0
    await ask(approval)
  })

  test('wakes the Bot without an answer, and leaves the question exactly as it was', async () => {
    const before = await question()

    expect(await shown()).toEqual({ status: 'available' })
    expect((await post('explain')).status).toBe(200)
    expect(woken).toHaveLength(1)
    expect(woken[0]).toMatchObject({ sender: EXPLAIN_SENDER, answers: undefined })
    expect(woken[0]!.text).toContain('not an answer, an approval or a refusal')
    expect(woken[0]!.text.split('\n')).not.toContain('Answer:')
    expect(await shown()).toEqual({ status: 'pending' })

    expect((await explain()).isError).toBeFalsy()
    const { explain: _explain, ...after } = (await question())!

    expect(after).toEqual(before!)
    expect(await shown()).toEqual({
      status: 'available',
      text: 'It is like changing the prices on the shelf.',
    })
    expect((await stored()).closedInputRequests).toBeUndefined()
    expect((await post('answer', { choices: ['Wait'] })).status).toBe(200)
    expect(await question()).toBeUndefined()
  })

  test('two taps at once, or from two people, wake the Bot once and decide nothing', async () => {
    const taps = await Promise.all([post('explain'), post('explain'), post('explain')])

    viewer = TEAMMATE
    expect((await post('explain')).status).toBe(200)
    expect(taps.map((tap) => tap.status)).toEqual([200, 200, 200])
    expect(woken).toHaveLength(1)
    expect((await question())?.status).toBe('open')
    expect((await stored()).closedInputRequests).toBeUndefined()
  })

  test('a teammate who may reply asks as a teammate; a viewer and an agent may not', async () => {
    viewer = TEAMMATE
    expect((await post('explain')).status).toBe(200)
    expect(woken[0]!.text).toContain('a teammate')
    expect(woken[0]!.actor).toBe(TEAMMATE)
    // Their turn still writes the explanation on the owner's question.
    expect((await explain(undefined, TEAMMATE)).isError).toBeFalsy()
    expect(await shown()).toMatchObject({ status: 'available' })

    await ask(approval)
    await agentConversations().updateOne({ sessionId }, { $set: { participantIds: [] } })
    expect((await post('explain')).status).toBe(403)
    viewer = OWNER
    agentRun = true
    expect((await post('explain')).status).toBe(403)
    expect(woken).toHaveLength(1)
    expect(await shown()).toEqual({ status: 'available' })
  })

  test('while it is on its way the Bot can neither change nor withdraw the question', async () => {
    await post('explain')
    const change = { label: 'x', requestId: 'q1', options: ['Publish now', 'Never'] }

    expect((await bot().update_user_decision!(change)).isError).toBe(true)
    expect(
      (await bot().update_user_decision!({ ...change, explanation: 'Other words.' })).isError,
    ).toBe(true)
    expect((await bot().withdraw_user_decision!({ label: 'x', requestId: 'q1' })).isError).toBe(
      true,
    )
    expect((await question())?.options).toEqual(['Publish', 'Wait'])
    await explain()
    expect((await bot().update_user_decision!(change)).isError).toBeFalsy()
  })

  test('a changed question drops the explanation of the one before, and can be explained anew', async () => {
    for (let round = 1; round <= EXPLANATIONS_MAX; round += 1) {
      await post('explain')
      await explain('Nothing is deleted.')
    }
    const change = { label: 'x', requestId: 'q1', question: 'Delete the price history?' }

    expect((await bot().update_user_decision!(change)).isError).toBeFalsy()
    expect((await question())?.question).toBe('Delete the price history?')
    expect(await shown()).toEqual({ status: 'available' })

    await post('explain')
    expect(woken.at(-1)!.text).not.toContain('Nothing is deleted.')
    await explain('The old prices are gone for good.')
    expect(await shown()).toEqual({
      status: 'available',
      text: 'The old prices are gone for good.',
    })
    expect((await question())?.status).toBe('open')
  })

  test('a change that lands as a person asks keeps the asking', async () => {
    await post('explain')
    await updateInputRequest(sessionId, OWNER, 'q1', { question: 'Delete the price history?' })
    expect(await shown()).toEqual({ status: 'pending' })
    expect((await explain()).isError).toBeFalsy()
  })

  test('an explanation nobody asked for is refused', async () => {
    expect((await explain()).isError).toBe(true)
    expect(await shown()).toEqual({ status: 'available' })
  })

  test('a turn that ends without explaining, or never starts, brings the button back', async () => {
    await post('explain')
    endTurn()
    await Bun.sleep(50)
    expect(await shown()).toEqual({ status: 'available' })

    startFails = true
    expect((await post('explain')).status).toBe(429)
    expect(await shown()).toEqual({ status: 'available' })
  })

  test('one queued behind another turn stays on its way until it goes stale', async () => {
    status = 'queued'
    await post('explain')
    endTurn()
    await Bun.sleep(50)
    expect(await shown()).toEqual({ status: 'pending' })
    await agentConversations().updateOne(
      { sessionId },
      { $set: { 'inputRequests.0.explain.pendingAt': new Date(Date.now() - EXPLAIN_STALE_MS) } },
    )
    expect(await shown()).toEqual({ status: 'available' })
    await post('explain')
    expect(woken).toHaveLength(2)
  })

  test('a question is explained a few times at most, and the last one stays on the card', async () => {
    for (let round = 1; round <= EXPLANATIONS_MAX; round += 1) {
      await post('explain')
      await explain(`Round ${round}`)
    }
    expect(woken[1]!.text).toContain('Round 1')
    expect(await shown()).toEqual({ status: 'used', text: `Round ${EXPLANATIONS_MAX}` })
    expect((await post('explain')).status).toBe(409)
    expect(woken).toHaveLength(EXPLANATIONS_MAX)
    expect((await question())?.status).toBe('open')
  })

  test('a card with its own way to answer, a topic and a closed question have no button', async () => {
    const own: Partial<InputRequest>[] = [
      { category: 'credential', secretName: 'KEY' },
      { category: 'integration', providers: ['github'] },
      { category: 'computer', desktop: { deviceId: 'd', display: 1, title: 'Box' } },
      { planId: '1' },
    ]

    for (const fields of own) {
      await ask({ ...approval, ...fields })
      expect(await shown()).toBeUndefined()
      expect((await post('explain')).status).toBe(409)
    }
    await ask(approval)
    await agentConversations().updateOne({ sessionId }, { $set: { botTopicOf: 'root' } })
    expect(await shown()).toBeUndefined()
    expect((await post('explain')).status).toBe(409)
    expect((await post('explain', {}, 'gone')).status).toBe(409)
    expect(woken).toHaveLength(0)
  })

  test('what is kept about the asking is never sent to an app', async () => {
    await post('explain')
    expect(JSON.stringify(serializeConversationDoc(await stored()))).not.toContain('messageId')
  })
})
