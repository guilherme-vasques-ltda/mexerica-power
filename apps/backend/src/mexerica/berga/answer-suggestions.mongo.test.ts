import { afterAll, beforeAll, beforeEach, describe, expect, spyOn, test } from 'bun:test'
import { Hono } from 'hono'
import { Collection, ObjectId } from 'mongodb'

import { config } from '@/config'
import { postChannelMessage } from '@/lib/agent/channel-chat'
import { withChannelPosts } from '@/lib/agent/channel-wake'
import { resolveInputRequestRecord } from '@/lib/agent/db/pending-decision'
import { agentConversations, agentMessages } from '@/lib/agent/db/shared'
import { agentRuns } from '@/lib/agent/run-admission'
import { decisionToolModule } from '@/lib/claude-code-preview/preview-tools/decisions'
import { closeDb, connectDb } from '@/lib/db'
import { errorHandler } from '@/lib/errors'
import { cliTokens, mintCliToken } from '@/lib/identity/cli-tokens'
import { createUserSession, userSessions } from '@/lib/identity/sessions'
import { teams, users } from '@/lib/identity/shared'
import { useAgentRunStore } from '@/lib/test/doubles/agent-run-store'
import { useRedis } from '@/lib/test/doubles/redis'
import { useFakeRuntimeRequests } from '@/lib/test/doubles/runtime-request-store'
import { useThreadRuntime } from '@/lib/test/doubles/thread-runtime'
import { useConversationTurn } from '@/lib/test/doubles/conversation-turn'
import { agent } from '@/routes/agent'
import { persistPreviewTurnContext } from '@/routes/agent/chat-preview-prepare'
import { createAgentRun } from '@/routes/agent/run-registry'

import { bergaDispatchDeps, setupBergaDispatch } from './dispatch'
import { bergaRequests } from './dispatch-store'
import { proposals } from './proposal-store'
import { answerBergaProposal } from './proposals'
import { registerBerga } from './routes'
import { specialistTools } from './tools'

import type { InputRequest } from '@/lib/agent/db/pending-decision'
import type { AgentConversation } from '@/lib/agent/db/shared'
import type { MessageMetadata } from '@/lib/agent/message-metadata'
import type { PreviewToolContext } from '@/lib/claude-code-preview/preview-tool-context'
import type { PreviewChatTurnArgs } from '@/routes/agent/chat-preview-run'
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
const wakes: { id: string; source: string; renderedText: string; metadata: MessageMetadata }[] = []
let redisOn = false
let currentChannels: string[] = []
const nativeDispatch = { ...bergaDispatchDeps }

useFakeRuntimeRequests()
useRedis({ redisEnabled: () => redisOn })
useAgentRunStore({ knownRunChannels: async () => currentChannels })
useThreadRuntime({ assertThreadRuntime: async () => undefined, currentPick: () => ({}) })
let anaToken: string
let biaToken: string

useConversationTurn({
  startConversationTurn: async (data, _target, text, source, metadata) => {
    if (metadata.sender.id.startsWith('channel:'))
      wakes.push({ id: data.messageId, source, renderedText: text, metadata })
    else told.push({ text, metadata })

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

type Card = { sessionId: string; requestId: string; team: string }

async function ask(
  request: Partial<InputRequest> = {},
  conversation: Partial<AgentConversation> = {},
): Promise<Card> {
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

const call = (card: Card, action: string, body?: unknown, token = anaToken, version = '') =>
  app.request(
    `/agent/conversations/${card.sessionId}/decisions/${card.requestId}/${action}?teamId=${card.team}${version}`,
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

const original = 'Compare outubro e novembro por região.'
const months = { question: 'Quais meses devo comparar?', options: undefined }
const newId = () => crypto.randomUUID()

const row = (fields: Partial<AgentConversation> = {}) => ({
  sessionId: newId(),
  teamId,
  userId: ana,
  title: 'Example',
  firstMessage: '',
  messageCount: 0,
  createdAt: date,
  lastActiveAt: date,
  generalAccess: 'none' as const,
  ...fields,
})

async function handoff({ signedIn = true, direct = false } = {}) {
  const origin = row({ avatar: '01', agentRuntime: 'claude-code', runtimeId: 'runtime-1' })
  const specialist = row({ avatar: '02', agentRuntime: 'claude-code', runtimeId: 'runtime-1' })
  const channel = row({ kind: 'channel', agentSessionIds: [origin.sessionId] })
  const sourceId = direct ? origin.sessionId : channel.sessionId
  const post = {
    id: newId(),
    text: original,
    signedIn,
    metadata: {
      version: 1 as const,
      source: 'nuphos' as const,
      sentAt: new Date().toISOString(),
      sender: { type: 'user' as const, id: ana, displayName: 'Example' },
    },
  }

  await agentConversations().insertMany([origin, specialist, channel])
  const turnOrigin = direct ? 'user' : 'trigger'
  const turnKey = newId()
  const run = createAgentRun(ana, origin.sessionId, newId(), undefined, {
    channelIds: direct ? [] : [channel.sessionId],
  })
  let messages: PreviewChatTurnArgs['messages']

  if (direct) {
    messages = [
      {
        id: post.id,
        role: 'user',
        metadata: post.metadata,
        parts: [{ type: 'text', text: original }],
      },
    ]
    await agentMessages().insertOne({
      sessionId: sourceId,
      userId: ana,
      messageId: post.id,
      role: 'user',
      index: 0,
      metadata: post.metadata,
      parts: messages[0]!.parts,
      createdAt: new Date(),
      updatedAt: new Date(),
    })
  } else {
    expect(await postChannelMessage(channel, post)).toBe(true)
    const [notice] = wakes

    expect(notice).toBeDefined()
    const enriched = await withChannelPosts(origin.sessionId, ana, [notice!])
    const [input] = enriched.messages

    expect(input?.metadata.channelPost?.id).toBe(post.id)
    messages = [
      {
        id: input!.id,
        role: 'user',
        metadata: input!.metadata,
        parts: [{ type: 'text', text: input!.renderedText }],
      },
    ]
  }
  agentRuns.set(run.key, run)
  await persistPreviewTurnContext(
    {
      sessionId: origin.sessionId,
      teamId,
      userId: ana,
      actorUserId: ana,
      origin: turnOrigin,
      signedIn: direct && signedIn,
      humanTurn: direct,
      messages,
      run,
    } as PreviewChatTurnArgs,
    turnKey,
  )

  currentChannels = direct ? [] : [channel.sessionId]
  redisOn = true
  Object.assign(bergaDispatchDeps, {
    pickRoute: async () => ({ reason: 'fixture' }),
    startTurn: async () => {},
  })

  const context = {
    sessionId: origin.sessionId,
    teamId,
    userId: ana,
    conversationOwnerUserId: ana,
    bergaRole: 'specialist',
    turnOrigin,
    turnKey,
    locale: 'pt-BR',
    ownerRequestId: direct && signedIn ? post.id : undefined,
  } as PreviewToolContext
  const consult = specialistTools()
    .flatMap((tool) => Object.entries(tool.handlers(context)))
    .find(([name]) => name === 'berga_consult')?.[1]
  const made = await consult!({
    botId: specialist.sessionId,
    title: 'Comparação',
    prompt: 'Compare os resultados por região.',
  })

  expect(made.isError).not.toBe(true)
  const proposal = await proposals().findOne({ userId: ana, originSessionId: origin.sessionId })

  expect(proposal?.requestSource?.messageId).toBe(signedIn ? post.id : undefined)
  const accepted = await answerBergaProposal({ userId: ana, teamId }, proposal!._id, true)
  const request = await bergaRequests().findOne({ _id: accepted.requestId })
  const sessionId = request!.steps[0]!.sessionId

  expect(request?.steps[0]?.status).toBe('running')
  expect(request?.requestSource?.messageId).toBe(signedIn ? post.id : undefined)
  expect(JSON.stringify(request?.requestSource ?? {})).not.toContain(original)
  redisOn = false
  agentRuns.clear()
  told.length = 0
  const result = await decisionToolModule({ publish: async () => {} }).handlers({
    ...context,
    sessionId,
    turnOrigin: 'user',
    bergaRole: undefined,
  }).request_user_decision!({
    label: 'Escolher meses',
    category: 'preference',
    question: months.question,
    body: 'Para comparar os resultados por região.',
  })

  expect(result.isError).not.toBe(true)
  const task = await agentConversations().findOne({ sessionId })

  expect(task?.inputRequests?.[0]?.status).toBe('open')

  return { sessionId, requestId: task!.inputRequests![0]!.id, team: teamId, post, sourceId }
}

async function v2(card: Card) {
  const response = await call(card, 'suggestion', undefined, anaToken, '&suggestionVersion=2')

  expect(response.status).toBe(200)
  const body = (await response.json()) as {
    version: number
    suggestion:
      | (
          | AnswerSuggestion
          | { requestId: string; source: 'request'; text: string; citation: string }
        )
      | null
  }

  expect(body.version).toBe(2)

  return body.suggestion
}

async function offered(card: Card) {
  const hint = await v2(card)

  expect(hint).toMatchObject({ text: 'outubro e novembro', source: 'request', citation: original })

  return { suggestedFrom: hint!.requestId, text: hint!.text!, revision: 0 }
}

describe.skipIf(!process.env.TEST_MONGODB_URI)('Berga suggests an answer already given', () => {
  beforeAll(async () => {
    if (config.mongoUri !== process.env.TEST_MONGODB_URI || !/test/i.test(config.mongoDb))
      throw new Error('Use an isolated Mongo test database')
    await connectDb()
    registerBerga()
    await setupBergaDispatch()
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
    redisOn = false
    agentRuns.clear()
    wakes.length = 0
    currentChannels = []
    Object.assign(bergaDispatchDeps, nativeDispatch)
    await bergaRequests().deleteMany({ userId: ana })
    await proposals().deleteMany({ userId: ana })
    await agentMessages().deleteMany({ userId: ana })
    await agentConversations().deleteMany({ userId: { $in: people } })
  })

  afterAll(async () => {
    redisOn = false
    agentRuns.clear()
    wakes.length = 0
    currentChannels = []
    Object.assign(bergaDispatchDeps, nativeDispatch)
    await bergaRequests().deleteMany({ userId: ana })
    await proposals().deleteMany({ userId: ana })
    await agentMessages().deleteMany({ userId: ana })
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
  test('one explicit confirmation after the owner’s channel handoff sends only the edited answer', async () => {
    const card = await handoff()

    expect(await suggested(card)).toBeNull()
    const answer = await offered(card)

    expect(told).toEqual([])
    expect((await call(card, 'answer', { ...answer, text: 'dezembro e janeiro' })).status).toBe(409)
    const confirm = () =>
      call(card, 'answer', { ...answer, text: 'dezembro e janeiro', editedSuggestion: true })

    expect(
      (await Promise.all([confirm(), confirm()])).map((r) => r.status).toSorted((a, b) => a - b),
    ).toEqual([200, 409])
    expect(told).toHaveLength(1)
    expect(told[0]?.text).toContain('dezembro e janeiro')
    expect(told[0]?.text).not.toContain(original)
    expect((await closedRecord(card))?.stated).toBeUndefined()
    expect(await v2(card)).toBeNull()
    expect(await suggested(await ask(months))).toBeNull()
  })

  test('a direct signed-in turn binds its own message', async () => {
    const card = await handoff({ direct: true })
    const answer = await offered(card)

    expect((await call(card, 'answer', answer)).status).toBe(200)
    expect(told).toHaveLength(1)
    expect(told[0]?.text).toContain('outubro e novembro')
    expect((await closedRecord(card))?.stated).toBeUndefined()
  })

  test('an unsigned channel post cannot become a source', async () => {
    expect(await v2(await handoff({ signedIn: false }))).toBeNull()
  })

  test('question revision and source deletion refuse the offer', async () => {
    const card = await handoff()
    const answer = await offered(card)

    await agentConversations().updateOne(
      { sessionId: card.sessionId },
      { $set: { 'inputRequests.0.revision': 1 } },
    )
    expect((await call(card, 'answer', answer)).status).toBe(409)
    expect((await call(card, 'answer', { ...answer, revision: 1 })).status).toBe(409)
    const fresh = await offered(card)

    await agentMessages().deleteOne({ sessionId: card.sourceId, messageId: card.post.id })
    expect((await call(card, 'answer', { ...fresh, revision: 1 })).status).toBe(409)
    expect(told).toEqual([])
  })

  test('edits and audience changes invalidate a previously displayed offer', async () => {
    const card = await handoff()
    const answer = await offered(card)
    const source = { sessionId: card.sourceId, messageId: card.post.id }

    await agentMessages().updateOne(source, {
      $set: { 'parts.0.text': 'Compare janeiro e fevereiro.' },
    })
    expect((await call(card, 'answer', answer)).status).toBe(409)
    await agentMessages().updateOne(source, { $set: { 'parts.0.text': original } })
    await agentConversations().updateOne(
      { sessionId: card.sourceId },
      { $set: { participantIds: [bia] } },
    )
    expect(await v2(card)).toBeNull()
    await agentConversations().updateOne(
      { sessionId: card.sourceId },
      { $unset: { participantIds: '' } },
    )
    await agentConversations().updateOne(
      { sessionId: card.sessionId },
      { $set: { generalAccess: 'view' } },
    )
    expect((await call(card, 'answer', answer)).status).toBe(409)
    expect(told).toEqual([])
  })

  test('a correction in the channel and team revocation each refuse the offer', async () => {
    const card = await handoff()
    const answer = await offered(card)
    const previous = await agentMessages().findOne({
      sessionId: card.sourceId,
      messageId: card.post.id,
    })

    await agentMessages().insertOne({
      ...previous!,
      _id: new ObjectId(),
      messageId: newId(),
      index: previous!.index + 1,
      parts: [{ type: 'text', text: 'Corrigindo, use o trimestre todo.' }],
    })
    expect((await call(card, 'answer', answer)).status).toBe(409)
    await agentMessages().deleteOne({ sessionId: card.sourceId, index: previous!.index + 1 })
    await teams().updateOne(
      { _id: new ObjectId(teamId), 'members.userId': new ObjectId(ana) },
      {
        $set: { 'members.$.deletedAt': new Date() },
      },
    )
    try {
      expect([403, 404, 409]).toContain((await call(card, 'answer', answer)).status)
    } finally {
      await teams().updateOne(
        { _id: new ObjectId(teamId), 'members.userId': new ObjectId(ana) },
        {
          $unset: { 'members.$.deletedAt': '' },
        },
      )
    }
    expect(told).toEqual([])
  })

  test('the source can be hidden and restored without a historical answer', async () => {
    const card = await handoff()
    const answer = await offered(card)
    const mute = (muted: boolean) =>
      call(card, 'suggestion', { muted, requestSource: answer.suggestedFrom })

    expect((await mute(true)).status).toBe(200)
    expect(await v2(card)).toBeNull()
    expect((await call(card, 'answer', answer)).status).toBe(409)
    expect((await mute(false)).status).toBe(200)
    expect(await offered(card)).toEqual(answer)
  })

  test('existing history and its silence still apply in a legitimate handoff', async () => {
    const card = await handoff()

    await answered({ text: 'outubro e novembro' }, months)
    const answer = await offered(card)

    expect((await call(card, 'suggestion', { muted: true })).status).toBe(200)
    expect(await v2(card)).toBeNull()
    expect((await call(card, 'suggestion', { muted: false })).status).toBe(200)
    await answered({ text: 'março e abril' }, months)
    expect(await v2(card)).toBeNull()
    expect((await call(card, 'answer', answer)).status).toBe(409)
  })

  test('the server switch disables a previously displayed source while v1 keeps its ordinary contract', async () => {
    const card = await handoff()
    const answer = await offered(card)
    const previous = process.env.MEXERICA_BERGA_REQUEST_PERIOD

    try {
      process.env.MEXERICA_BERGA_REQUEST_PERIOD = 'false'
      expect(await v2(card)).toBeNull()
      expect((await call(card, 'answer', answer)).status).toBe(409)
      expect(await suggested(card)).toBeNull()
    } finally {
      if (previous === undefined) delete process.env.MEXERICA_BERGA_REQUEST_PERIOD
      else process.env.MEXERICA_BERGA_REQUEST_PERIOD = previous
    }
  })
  test('restricts the recoverable question context and choices on the persisted card', async () => {
    await answered({ text: 'outubro e novembro' }, months)
    const card = await handoff()
    const answer = await offered(card)

    for (const context of [
      { body: 'Não compare outubro e novembro.' },
      { body: 'É necessário autorizar a cobrança no cartão.' },
      { body: 'A comparação será encaminhada ao cliente.' },
      { body: 'Para comparar os resultados de marzo.' },
      { body: 'Compare apenas meses de 2025.' },
      {
        body: 'Para comparar os resultados por região.',
        options: ['outubro e novembro', 'novembro e outubro'],
      },
    ]) {
      await agentConversations().updateOne(
        { sessionId: card.sessionId },
        {
          $set: Object.fromEntries(
            Object.entries(context).map(([key, value]) => [`inputRequests.0.${key}`, value]),
          ),
        },
      )
      expect(await v2(card)).toBeNull()
      expect((await call(card, 'answer', answer)).status).toBe(409)
    }
    expect(told).toEqual([])
  })

  test('v2 cannot reveal or confirm conflicting history when a routing read fails', async () => {
    const earlier = await answered({ text: 'março e abril' }, months)
    const card = await handoff()
    const source = { sessionId: card.sourceId, messageId: card.post.id }
    const message = await agentMessages().findOneAndDelete(source)
    const history = await v2(card)

    expect(history?.requestId).toStartWith('answer-history-v2:')
    expect(history?.text).toBe('março e abril')
    expect((await suggested(card))?.requestId).toBe(earlier.requestId)
    await agentMessages().insertOne(message!)
    expect(await v2(card)).toBeNull()

    const fail = spyOn(Collection.prototype, 'distinct')
    const unavailable = () => Promise.reject(new Error('Routing read unavailable'))

    try {
      fail.mockImplementationOnce(unavailable)
      expect(await v2(card)).toBeNull()
      fail.mockImplementationOnce(unavailable)
      expect(
        (await call(card, 'answer', { suggestedFrom: history?.requestId, text: history?.text }))
          .status,
      ).toBe(409)
      expect((await suggested(card))?.requestId).toBe(earlier.requestId)
    } finally {
      fail.mockRestore()
    }
    expect(told).toEqual([])
  })

  test('v2 still confirms ordinary historical answers without a linked period', async () => {
    await answered()
    const card = await ask()
    const history = await v2(card)

    expect(history?.requestId).toStartWith('answer-history-v2:')
    expect(
      (await call(card, 'answer', { choices: ['Warm'], suggestedFrom: history?.requestId })).status,
    ).toBe(200)
    expect((await closedRecord(card))?.stated).toBeUndefined()
  })

  test('a webhook or guest added to the task prevents the atomic close', async () => {
    const card = await handoff()

    await offered(card)
    for (const change of [{ webhookId: 'new-hook' }, { guestAgentIds: ['new-guest'] }]) {
      await agentConversations().updateOne({ sessionId: card.sessionId }, { $set: change })
      expect(
        await resolveInputRequestRecord(card.sessionId, ana, card.requestId, {
          privateTeamId: teamId,
          expectedRevision: 0,
        }),
      ).toBeNull()
      await agentConversations().updateOne(
        { sessionId: card.sessionId },
        { $unset: Object.fromEntries(Object.keys(change).map((key) => [key, ''])) },
      )
    }
    expect(await v2(card)).not.toBeNull()
  })
})
