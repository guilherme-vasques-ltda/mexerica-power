import { afterAll, beforeAll, beforeEach, describe, expect, test } from 'bun:test'
import { Hono } from 'hono'
import { ObjectId } from 'mongodb'

import { config } from '@/config'
import { agentConversations } from '@/lib/agent/db/shared'
import { closeDb, connectDb } from '@/lib/db'
import { errorHandler } from '@/lib/errors'
import { cliTokens, mintCliToken } from '@/lib/identity/cli-tokens'
import { createUserSession, userSessions } from '@/lib/identity/sessions'
import { teams, users } from '@/lib/identity/shared'
import { useConversationTurn } from '@/lib/test/doubles/conversation-turn'
import { agent } from '@/routes/agent'

import type { InputRequest } from '@/lib/agent/db/pending-decision'
import type { AgentConversation } from '@/lib/agent/db/shared'
import type { MessageMetadata } from '@/lib/agent/message-metadata'
import type { AnswerSuggestion } from './answer-suggestions'

const id = () => new ObjectId().toHexString()
const ana = id()
const bia = id()
const teamId = id()
const otherTeam = id()
const people = [ana, bia]
const date = new Date()
const app = new Hono().route('/agent', agent).onError(errorHandler)
const told: { text: string; metadata?: MessageMetadata }[] = []
let anaToken: string
let biaToken: string

useConversationTurn({
  startConversationTurn: async (_data, _target, text, _source, metadata) => {
    told.push({ text, metadata })

    return { status: 'started' as const, run: Promise.resolve(undefined) }
  },
})

const palette: InputRequest = {
  id: 'fixture',
  category: 'preference',
  question: 'Which palette should I use?',
  options: ['Warm', 'Cool'],
  askedAt: date,
  status: 'open',
}

async function ask(
  request: Partial<InputRequest> = {},
  conversation: Partial<AgentConversation> = {},
) {
  const sessionId = crypto.randomUUID()
  const requestId = crypto.randomUUID()

  await agentConversations().insertOne({
    sessionId,
    userId: ana,
    teamId,
    title: 'Example task',
    firstMessage: '',
    messageCount: 0,
    generalAccess: 'none',
    createdAt: date,
    lastActiveAt: new Date(),
    ...conversation,
    inputRequests: [{ ...palette, ...request, id: requestId }],
  })

  return { sessionId, requestId, team: conversation.teamId ?? teamId }
}

type Card = Awaited<ReturnType<typeof ask>>

const call = (card: Card, action: string, body?: unknown, token = anaToken) =>
  app.request(
    `/agent/conversations/${card.sessionId}/decisions/${card.requestId}/${action}?teamId=${card.team}`,
    {
      method: body === undefined ? 'GET' : 'POST',
      headers: { authorization: `Bearer ${token}`, 'content-type': 'application/json' },
      ...(body === undefined ? {} : { body: JSON.stringify(body) }),
    },
  )

async function suggested(card: Card): Promise<AnswerSuggestion | null> {
  const response = await call(card, 'suggestion')

  expect(response.status).toBe(200)

  return ((await response.json()) as { suggestion: AnswerSuggestion | null }).suggestion
}

async function answered(
  body: Record<string, unknown> = { choices: ['Warm'] },
  request: Partial<InputRequest> = {},
  conversation: Partial<AgentConversation> = {},
  token = anaToken,
) {
  const card = await ask(request, conversation)

  expect((await call(card, 'answer', body, token)).status).toBe(200)

  return card
}

const closedRecord = async ({ sessionId }: Card) =>
  (await agentConversations().findOne({ sessionId }))?.closedInputRequests?.[0]

describe.skipIf(!process.env.TEST_MONGODB_URI)('Berga suggests an answer already given', () => {
  beforeAll(async () => {
    if (config.mongoUri !== process.env.TEST_MONGODB_URI || !/test/i.test(config.mongoDb))
      throw new Error('Use an isolated Mongo test database')
    await connectDb()
    await users().insertMany(
      people.map((person) => ({
        _id: new ObjectId(person),
        name: 'Example',
        username: person,
        email: `${person}@example.invalid`,
        language: 'en',
        avatarURL: '',
        createdAt: date,
        updatedAt: date,
      })),
    )
    await teams().insertMany(
      [teamId, otherTeam].map((team) => ({
        _id: new ObjectId(team),
        name: 'Test',
        avatarUrl: '',
        ownerID: new ObjectId(ana),
        contactEmails: [],
        createdAt: date,
        updatedAt: date,
        members: people.map((person) => ({
          userId: new ObjectId(person),
          role: 'ADMINISTRATOR' as const,
          joinedAt: date,
        })),
      })),
    )
    anaToken = await createUserSession(ana)
    biaToken = await createUserSession(bia)
  })

  beforeEach(async () => {
    told.length = 0
    await agentConversations().deleteMany({ userId: { $in: people } })
  })

  afterAll(async () => {
    await agentConversations().deleteMany({ userId: { $in: people } })
    await userSessions().deleteMany({ userId: { $in: people } })
    await cliTokens().deleteMany({ userId: { $in: people } })
    await users().deleteMany({ _id: { $in: people.map((v) => new ObjectId(v)) } })
    await teams().deleteMany({ _id: { $in: [teamId, otherTeam].map((v) => new ObjectId(v)) } })
    await closeDb()
  })

  test('the same question offers the earlier answer with its source, and never answers by itself', async () => {
    const source = await answered()
    const again = await ask({
      question: '  which palette should I use ',
      options: ['Cool', 'Warm'],
    })

    told.length = 0
    expect(await suggested(again)).toEqual({
      requestId: source.requestId,
      sessionId: source.sessionId,
      title: 'Example task',
      question: palette.question,
      choices: ['Warm'],
      answeredAt: (await closedRecord(source))?.stated?.at.toISOString() ?? '',
    })
    expect(told).toEqual([])
    expect(await suggested(await ask({ options: ['Warm', 'Cool', 'Neutral'] }))).toBeNull()
    expect(await suggested(await ask({ question: 'Which font should I use?' }))).toBeNull()
  })

  test('a confirmed suggestion is marked as Berga’s, keeps its first date and is no new source', async () => {
    const source = await answered()
    const saidAt = (await closedRecord(source))?.stated?.at.toISOString()
    const again = await ask()

    told.length = 0
    const body = { choices: ['Warm'], answeredIn: 'inbox', suggestedFrom: source.requestId }

    expect((await call(again, 'answer', body)).status).toBe(200)
    expect(told).toHaveLength(1)
    expect(told[0]?.metadata?.answeredCard?.bergaSaidAt).toBe(saidAt)
    expect((await closedRecord(again))?.stated).toBeUndefined()
    expect((await suggested(await ask()))?.requestId).toBe(source.requestId)
    // An answer the person picks themselves carries no such mark.
    await answered()
    expect(told[1]?.metadata?.answeredCard).toBeDefined()
    expect(told[1]?.metadata?.answeredCard?.bergaSaidAt).toBeUndefined()
  })

  test('confirming twice at once answers only once', async () => {
    const source = await answered()
    const again = await ask()

    told.length = 0
    const confirm = () =>
      call(again, 'answer', { choices: ['Warm'], suggestedFrom: source.requestId })
    const statuses = (await Promise.all([confirm(), confirm()])).map(({ status }) => status)

    expect(new Set(statuses)).toEqual(new Set([200, 409]))
    expect(told).toHaveLength(1)
  })

  test('a suggestion that is not the server’s own is refused and the question stays open', async () => {
    const source = await answered()
    const again = await ask()

    told.length = 0
    for (const body of [
      { choices: ['Cool'], suggestedFrom: source.requestId },
      { choices: ['Warm'], suggestedFrom: 'made-up' },
      { text: 'Warm', suggestedFrom: source.requestId },
    ])
      expect((await call(again, 'answer', body)).status).toBe(409)
    expect(told).toEqual([])
    expect((await suggested(again))?.requestId).toBe(source.requestId)
  })

  test('approvals, risks, secrets, connections, plans, Plugins and settings cards never take part', async () => {
    const cards: Partial<InputRequest>[] = [
      { category: 'approval' },
      { category: 'risk_tradeoff' },
      { planId: '#1' },
      { files: ['group-1'] },
      { questions: [{ question: 'One?' }, { question: 'Two?' }] },
      { question: 'Should I deploy to production?' },
      { options: ['Delete the old files', 'Keep them'] },
      { futureCardKind: { id: 'x' } } as Partial<InputRequest>,
    ]

    for (const request of cards) {
      const choice = request.options?.[0] ?? 'Warm'

      expect(
        (await closedRecord(await answered({ choices: [choice] }, request)))?.stated,
      ).toBeUndefined()
    }
    await answered()
    for (const request of [
      ...cards.slice(0, 5),
      { category: 'credential', secretName: 'KEY' },
      { category: 'integration', providers: ['github'] },
      { mexericaConnect: { service: 'gmail' } },
      { mexericaSettings: { proposalId: 'p1' } },
    ])
      expect(await suggested(await ask(request as Partial<InputRequest>))).toBeNull()
  })

  test('only the owner’s own signed-in answer counts, in the same team', async () => {
    const { token } = await mintCliToken({ kind: 'personal', userId: ana, name: 'Example' })
    const shared = { generalAccess: 'reply', participantIds: [bia] } as Partial<AgentConversation>

    expect((await closedRecord(await answered(undefined, {}, {}, token)))?.stated).toBeUndefined()
    const byTeammate = await ask({}, shared)
    const reply = await call(byTeammate, 'answer', { choices: ['Warm'] }, biaToken)

    expect(reply.status).toBe(200)
    expect((await closedRecord(byTeammate))?.stated).toBeUndefined()
    await answered({ choices: ['Cool'] }, {}, { userId: bia }, biaToken)
    await answered({ choices: ['Cool'] }, {}, { teamId: otherTeam })
    expect(await suggested(await ask())).toBeNull()

    await answered()
    const open = await ask({}, shared)

    expect((await suggested(open))?.choices).toEqual(['Warm'])
    expect((await call(open, 'suggestion', undefined, token)).status).toBe(403)
    expect([403, 404]).toContain((await call(open, 'suggestion', undefined, biaToken)).status)
    expect([403, 404]).toContain((await call(open, 'suggestion', { muted: true }, biaToken)).status)
  })

  test('words are kept only when short and with no secret', async () => {
    const free = { question: 'What should I call you?', options: undefined }

    await answered({ text: 'x'.repeat(281) }, free)
    await answered({ text: 'my password is hunter2' }, free)
    expect(await suggested(await ask(free))).toBeNull()
    await answered({ text: 'Ana' }, free)
    expect((await suggested(await ask(free)))?.text).toBe('Ana')
  })

  test('two answers that disagree are not suggested', async () => {
    await answered({ choices: ['Cool'] })
    await answered({ choices: ['Warm'] })
    expect(await suggested(await ask())).toBeNull()
    await answered({ choices: ['Warm'] })
    expect((await suggested(await ask()))?.choices).toEqual(['Warm'])
  })

  test('“don’t suggest again” holds for later answers and can be undone, even once answered', async () => {
    await answered()
    const open = await ask()

    expect((await call(open, 'suggestion', { muted: true })).status).toBe(200)
    expect(await suggested(open)).toBeNull()
    expect((await call(open, 'answer', { choices: ['Warm'] })).status).toBe(200)
    expect(await suggested(await ask())).toBeNull()
    expect((await call(open, 'suggestion', { muted: false })).status).toBe(200)
    expect((await suggested(await ask()))?.choices).toEqual(['Warm'])
    const never = await ask({ question: 'Which font?' })

    expect((await call(never, 'suggestion', { muted: true })).status).toBe(409)
  })
})
