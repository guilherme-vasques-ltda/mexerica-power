import { randomUUID } from 'node:crypto'

import { afterAll, afterEach, beforeAll, beforeEach, describe, expect, test } from 'bun:test'
import { Hono } from 'hono'
import { ObjectId } from 'mongodb'

import { config } from '@/config'
import { agentConversations } from '@/lib/agent/db/shared'
import { closeDb, connectDb, db } from '@/lib/db'
import { errorHandler } from '@/lib/errors'
import { BERGA_TEAM_DATA } from '@/mexerica/team-data/berga-data'

import { briefPreferences } from '../brief-store'
import { ensureDirector } from '../director-store'
import { BERGA_SOURCE } from '../marker'
import { createBergaRoutes } from '../routes'
import { routePolicies } from '../routing-policy'

import { observeCouncilEvidence } from './evidence'
import { councilModelInput } from './model'
import { getCouncil } from './service'
import { councils, setupCouncilIndexes } from './store'
import { councilWorkerDeps, runCouncilStep } from './worker'

import type { CouncilConfirmation, CouncilDraft, CouncilRequest, CouncilRound } from './types'
import type { AgentConversation } from '@/lib/agent/db/shared'
import type { TeamAuthVariables } from '@/lib/identity/request-variables'

const owner = new ObjectId()
const teammate = new ObjectId()
const team = new ObjectId()
const scope = { teamId: team.toHexString(), userId: owner.toHexString() }
const other = { ...scope, userId: teammate.toHexString() }
const originSessionId = randomUUID()
const first = randomUUID()
const second = randomUUID()
const otherBot = randomUUID()
const reserved = randomUUID()
const originalGateway = { ...config.mexericaAiGateway }
const originalDirectorEnabled = config.mexericaBergaAutopilot.directorEnabled
const originalSecret = config.auth.jwtSecret
const silences = () => db().collection('mexerica_notice_silence_v1')
const slackLinks = () => db().collection('slack_agent_threads')
const draft: CouncilDraft = {
  originSessionId,
  decisionId: 'choice',
  question: 'Keep the price or try a discount?',
  options: ['Normal price', '10% discount'],
  facts: ['Cost is 60'],
  constraints: ['No restocking'],
  participantIds: [first, second],
  locale: 'en',
}
const opinion = {
  proposal: 'Keep the normal price.',
  alternative: 'Offer 10% off.',
  assumption: 'Sales volume will not move.',
  test: 'Review historical demand.',
}
const different = { ...opinion, proposal: 'Try a discount.', assumption: 'Volume will rise.' }
const critique = { blindSpot: 'Seasonality.', objection: 'A holiday could change demand.' }
const result = {
  recommendation: 'Keep the normal price.',
  decisiveFact: 'Additional demand is unknown.',
  objection: 'The holiday may change demand.',
  changeCondition: 'Revisit if forecasts change.',
}

type Ask = typeof councilWorkerDeps.ask

function ownerApp(userId = scope.userId, signedIn = true) {
  const app = new Hono<{ Variables: TeamAuthVariables }>()

  app.onError(errorHandler)
  app.use('*', async (c, next) => {
    if (signedIn) c.set('sessionId', 'human')
    c.set('teamId', scope.teamId)
    c.set('userId', userId)
    await next()
  })
  app.route('/berga', createBergaRoutes())

  return app
}

const app = ownerApp()
const base = '/berga/council'
const post = (body: unknown, method = 'POST') => ({
  method,
  headers: { 'Content-Type': 'application/json' },
  body: JSON.stringify(body),
})

async function checked<T>(response: Response): Promise<T> {
  const payload = await response.json()

  expect({ status: response.status, error: (payload as { error?: unknown }).error }).toEqual({
    status: 200,
    error: undefined,
  })

  return payload as T
}
type Preview = {
  draft: CouncilDraft
  previewToken?: string
  participants: { botId: string }[]
  canStart: boolean
}
const previewPayload = (preview: Preview): CouncilConfirmation => {
  const { previewToken, draft: normalized } = preview

  if (!previewToken || !normalized.participantIds) throw new Error('Test preview cannot start')

  return { ...normalized, participantIds: normalized.participantIds, previewToken }
}
const previewDraft = async (extra: Partial<CouncilDraft> = {}) =>
  checked<Preview>(await app.request(`${base}/preview`, post({ ...draft, ...extra })))
const reviewedDraft = async (extra?: Partial<CouncilDraft>) =>
  previewPayload(await previewDraft(extra))
const confirm = async (extra?: Partial<CouncilDraft>) =>
  checked<CouncilRequest>(await app.request(base, post(await reviewedDraft(extra))))

async function load(id: string) {
  const doc = await councils().findOne({ _id: id })

  if (!doc) throw new Error('Missing test request')

  return doc
}
async function step(id: string, ask: Ask) {
  await runCouncilStep(await load(id), { ...councilWorkerDeps, ask })

  return getCouncil(scope, id)
}
const answer =
  (value: object): Ask =>
  async () =>
    JSON.stringify(value)
const control = async (id: string, action: string, version = 1) =>
  checked<CouncilRequest>(await app.request(`${base}/${id}/${action}`, post({ version })))
const conversation = (
  sessionId: string,
  extra: Partial<AgentConversation> = {},
): AgentConversation => ({
  ...scope,
  sessionId,
  title: 'Case',
  createdAt: new Date(),
  lastActiveAt: new Date(),
  firstMessage: 'PRIVATE TRANSCRIPT',
  messageCount: 1,
  generalAccess: 'none',
  ...extra,
})

describe.skipIf(!process.env.TEST_MONGODB_URI)(
  'Council through private Berga and Mongo claims',
  () => {
    beforeAll(async () => {
      await connectDb()
      await setupCouncilIndexes()
      await db()
        .collection('teams')
        .insertOne({
          _id: team,
          ownerID: owner,
          createdAt: new Date(),
          name: 'Council',
          members: [
            { userId: owner, role: 'ADMINISTRATOR' },
            { userId: teammate, role: 'EDITOR' },
          ],
        })
      await db().collection('users').insertOne({ _id: owner, signupSource: 'email' })
    })
    beforeEach(async () => {
      config.auth.jwtSecret = 'council-test-preview-signature'
      config.mexericaBergaAutopilot.directorEnabled = true
      Object.assign(config.mexericaAiGateway, {
        enabled: true,
        allowedUsers: [scope.userId],
        routes: [{ id: 'approved-text', route: 'fixture-model' }],
      })
      await agentConversations().insertMany([
        conversation(originSessionId, { metadata: { source: BERGA_SOURCE } }),
        conversation(first, {
          avatar: '05-rembrandt',
          title: 'Finance reviewer',
          instructions: 'PRIVATE MISSION',
        }),
        conversation(second, { avatar: '05-rembrandt', title: 'Sales reviewer' }),
        conversation(otherBot, {
          avatar: '05-rembrandt',
          title: 'Other member reviewer',
          ...other,
        }),
        conversation(reserved, {
          avatar: '05-rembrandt',
          title: 'Reserved reviewer',
          reservedFromBots: true,
        }),
      ])
      await routePolicies().insertMany(
        [first, second].map((botId, index) => ({
          ...scope,
          botId,
          revision: 1,
          summary: index === 0 ? 'Margin and forecast' : 'Buyer demand',
          updatedBy: scope.userId,
          updatedAt: new Date(),
        })),
      )
    })
    afterEach(async () => {
      Object.assign(config.mexericaAiGateway, originalGateway)
      config.auth.jwtSecret = originalSecret
      config.mexericaBergaAutopilot.directorEnabled = originalDirectorEnabled
      await silences().deleteOne({ _id: owner })
      await slackLinks().deleteMany({ councilTestTeam: scope.teamId })
      await Promise.all(BERGA_TEAM_DATA.map((entry) => entry.eraseTeam?.(scope.teamId)))
      await agentConversations().deleteMany({ teamId: scope.teamId })
    })
    afterAll(async () => {
      await db().collection('teams').deleteOne({ _id: team })
      await db().collection('users').deleteOne({ _id: owner })
      await closeDb()
    })

    test('preview is read only, omits ineligible Agents, and concurrent confirmation uses one private card', async () => {
      const preview = await checked<{ canStart: boolean; participants: { botId: string }[] }>(
        await app.request(`${base}/preview`, post(draft)),
      )

      expect(preview.canStart).toBe(true)
      const ids = preview.participants.map(({ botId }) => botId)
      const compare = (a: string, b: string) => a.localeCompare(b)

      expect(ids.toSorted(compare)).toEqual([first, second].toSorted(compare))
      expect(await councils().countDocuments(scope)).toBe(0)
      const reviewed = await reviewedDraft()
      const submit = async () => checked<CouncilRequest>(await app.request(base, post(reviewed)))
      const [a, b] = await Promise.all([submit(), submit()])

      expect(a.id).toBe(b.id)
      expect(await councils().countDocuments(scope)).toBe(1)
      const list = await app.request(`${base}?originSessionId=${originSessionId}`)

      expect(list.headers.get('Cache-Control')).toBe('private, no-store')
      expect((await checked<{ requests: CouncilRequest[] }>(list)).requests[0]?.id).toBe(a.id)
      expect((await ownerApp(other.userId).request(`${base}/${a.id}`)).status).toBe(404)
      expect((await ownerApp(scope.userId, false).request(`${base}/${a.id}`)).status).toBe(403)
      expect((await load(a.id)).current.attempts).toEqual([])
    })

    test('approval binds the order, perspectives and effective route seen in the preview', async () => {
      const empty = randomUUID()

      await agentConversations().insertOne(
        conversation(empty, {
          avatar: '05-rembrandt',
          visualOnlyAvatar: true,
          title: 'No perspective',
        }),
      )
      const seen = await previewDraft()

      expect(seen.participants.map(({ botId }) => botId)).not.toContain(empty)
      const approved = previewPayload(seen)

      expect((await app.request(base, post(draft))).status).toBeGreaterThanOrEqual(400)
      expect(
        (await app.request(base, post({ ...approved, participantIds: [second, first] }))).status,
      ).toBe(409)
      for (const change of [
        { question: 'Another question?' },
        { options: ['Normal price', '20% discount'] },
        { facts: ['Cost is 61'] },
        { constraints: [] },
      ])
        expect((await app.request(base, post({ ...approved, ...change }))).status).toBe(409)
      await routePolicies().updateOne(
        { ...scope, botId: first },
        { $set: { summary: 'Changed perspective' } },
      )
      expect((await app.request(base, post(approved))).status).toBe(409)
      const current = await reviewedDraft({ participantIds: [second, first] })

      config.mexericaAiGateway.routes = [{ id: 'approved-text', route: 'different-upstream-model' }]
      expect((await app.request(base, post(current))).status).toBe(409)
      expect(await councils().countDocuments(scope)).toBe(0)
      const { id, participants, sharedModel } = await confirm({ participantIds: [second, first] })

      expect(participants.map(({ botId }) => botId)).toEqual([second, first])
      expect(sharedModel).toBe(true)
      config.mexericaAiGateway.routes = [{ id: 'approved-text', route: 'third-upstream-model' }]
      expect(await step(id, answer(opinion))).toMatchObject({ status: 'stopped', callsUsed: 0 })
    }, 30_000)

    test('a private Berga cannot start or read Council while linked to an external channel', async () => {
      const reviewed = await reviewedDraft()

      await slackLinks().insertOne({ sessionId: originSessionId, councilTestTeam: scope.teamId })
      expect((await app.request(base, post(reviewed))).status).toBe(404)
      await slackLinks().deleteOne({ sessionId: originSessionId, councilTestTeam: scope.teamId })
      const { id } = await confirm()

      await agentConversations().updateOne(
        { sessionId: originSessionId },
        { $set: { public: true } },
      )
      expect((await app.request(`${base}/${id}`)).status).toBe(404)
    }, 30_000)

    test('two isolated opinions and blind review make exactly four stateless requests', async () => {
      const { id } = await confirm()
      const sent: string[] = []
      const firstOpinion = {
        ...opinion,
        proposal: 'Finance reviewer supports https://private.example/path',
      }
      const answers = [firstOpinion, different, critique, result]
      const ask: Ask = async (_scope, input) => {
        sent.push(input.user)

        return JSON.stringify(answers.shift())
      }

      expect((await step(id, ask)).opinions).toEqual({})
      expect((await load(id)).current.opinions.a).toEqual(firstOpinion)
      const detail = await checked<CouncilRequest>(await app.request(`${base}/${id}`))
      const list = await checked<{ requests: CouncilRequest[] }>(await app.request(base))

      expect(detail.opinions).toEqual({})
      expect(list.requests.find((request) => request.id === id)?.opinions).toEqual({})
      await agentConversations().updateOne(
        { sessionId: originSessionId },
        { $set: { firstMessage: 'NEXT APPOINTMENT' } },
      )
      await Promise.all([step(id, ask), step(id, ask)])
      expect(sent).toHaveLength(2)
      expect((await getCouncil(scope, id)).opinions).toEqual({ a: firstOpinion, b: different })
      await step(id, ask)
      const final = await step(id, ask)

      expect(final).toMatchObject({
        status: 'completed',
        result,
        callsUsed: 4,
        sharedModel: true,
        missing: [],
      })
      const [a, b, critic, judge] = sent.map(
        (value) => JSON.parse(value) as Record<string, unknown>,
      )
      const material = {
        question: draft.question,
        options: draft.options,
        facts: draft.facts,
        constraints: draft.constraints,
      }

      expect(a).toEqual({ ...material, perspective: 'Margin and forecast' })
      expect(b).toEqual({ ...material, perspective: 'Buyer demand' })
      expect(critic?.opinions).toHaveLength(2)
      expect(judge?.critique).toEqual(critique)
      expect(sent.join(' ')).not.toMatch(
        /PRIVATE (MISSION|TRANSCRIPT)|NEXT APPOINTMENT|Finance reviewer|private\.example/u,
      )
      const { current } = await load(id)

      expect(councilModelInput(current, 'judge').user).not.toBe(
        councilModelInput(current, 'judge', true).user,
      )
      await step(id, ask)
      expect(sent).toHaveLength(4)
    }, 30_000)

    test('pause saves the deadline and recovery never replays an uncertain charge', async () => {
      const { id, deadlineAt } = await confirm()

      await step(id, answer(opinion))
      expect(await control(id, 'pause')).toMatchObject({ status: 'paused', opinions: {} })
      expect((await step(id, answer(opinion))).callsUsed).toBe(1)
      expect((await control(id, 'resume')).deadlineAt).toBe(deadlineAt)
      await councils().updateOne(
        { _id: id },
        {
          $set: {
            'current.status': 'running',
            'current.claim': { stage: 'opinion_b', token: 'stranded', leaseUntil: new Date(0) },
          },
          $push: { 'current.attempts': 'opinion_b' },
          $inc: { sequence: 1 },
        },
      )
      let sends = 0
      const count: Ask = async () => {
        sends++

        return null
      }

      await step(id, count)
      expect(await step(id, count)).toMatchObject({
        status: 'partial',
        callsUsed: 2,
        interruptionUnconfirmed: true,
        opinions: { a: opinion },
      })
      expect(sends).toBe(0)
    })

    test('finish freezes received material, expiry is read only, and access loss stops further work', async () => {
      const { id } = await confirm()

      await step(id, answer(opinion))
      const started = Promise.withResolvers<void>()
      const reply = Promise.withResolvers<string>()
      const pending = step(id, async () => {
        started.resolve()

        return reply.promise
      })

      await started.promise
      expect(await control(id, 'finish')).toMatchObject({
        status: 'partial',
        interruptionUnconfirmed: true,
        opinions: { a: opinion },
        missing: ['opinion_b', 'critic', 'judge'],
      })
      reply.resolve(JSON.stringify(opinion))
      expect((await pending).opinions).toEqual({ a: opinion })

      const past = await confirm({ decisionId: 'past' })

      await councils().updateOne({ _id: past.id }, { $set: { 'current.deadlineAt': new Date(0) } })
      expect((await getCouncil(scope, past.id)).status).toBe('expired')
      expect((await load(past.id)).current.status).toBe('queued')
      expect((await step(past.id, answer(opinion))).callsUsed).toBe(0)
      const revoked = await confirm({ decisionId: 'revoked' })

      await agentConversations().updateOne(
        { sessionId: originSessionId },
        { $set: { generalAccess: 'view' } },
      )
      await runCouncilStep(await load(revoked.id), { ...councilWorkerDeps, ask: answer(opinion) })
      expect((await load(revoked.id)).current).toMatchObject({ status: 'stopped', attempts: [] })
      expect((await app.request(`${base}/${revoked.id}`)).status).toBe(404)
    })

    test('offer has no question text, stale previews cannot start, and an invitation leaves its choice open', async () => {
      const task = randomUUID()

      await agentConversations().insertOne(
        conversation(task, {
          metadata: { source: 'app' },
          inputRequests: [
            {
              id: 'q1',
              status: 'open',
              category: 'risk_tradeoff',
              question: draft.question,
              options: draft.options,
              askedAt: new Date(),
              body: 'PRIVATE TEXT',
            },
          ],
        }),
      )
      const offerPath = `${base}/offer?sessionId=${task}&questionId=q1`

      expect(await checked<Record<string, unknown>>(await app.request(offerPath))).toEqual({})
      await ensureDirector(scope, new Date(), 'en')
      await briefPreferences().updateOne(
        scope,
        { $set: { quietStart: 0, quietEnd: 0 } },
        { upsert: true },
      )
      config.mexericaBergaAutopilot.directorEnabled = false
      expect(await checked<Record<string, unknown>>(await app.request(offerPath))).toEqual({})
      config.mexericaBergaAutopilot.directorEnabled = true
      const offered = await checked<{ offer: { invite: NonNullable<CouncilDraft['invite']> } }>(
        await app.request(offerPath),
      )

      expect(JSON.stringify(offered)).not.toContain(draft.question)
      const prepared = await checked<Preview>(
        await app.request(`${base}/offer/prepare`, post(offered.offer.invite)),
      )

      expect(prepared.draft).toMatchObject({ question: draft.question, facts: [] })
      expect(await councils().countDocuments(scope)).toBe(0)
      const reviewed = previewPayload(prepared)

      await silences().insertOne({ _id: owner, until: new Date(Date.now() + 60_000).toISOString() })
      expect(await checked<Record<string, unknown>>(await app.request(offerPath))).toEqual({})
      expect((await app.request(`${base}/offer/prepare`, post(offered.offer.invite))).status).toBe(
        409,
      )
      expect((await app.request(base, post(reviewed))).status).toBe(409)
      await silences().deleteOne({ _id: owner })
      await slackLinks().insertOne({ sessionId: task, councilTestTeam: scope.teamId })
      expect(await checked<Record<string, unknown>>(await app.request(offerPath))).toEqual({})
      expect((await app.request(base, post(reviewed))).status).toBe(409)
      await slackLinks().deleteOne({ sessionId: task, councilTestTeam: scope.teamId })
      await agentConversations().updateOne(
        { sessionId: task, 'inputRequests.id': 'q1' },
        { $set: { 'inputRequests.$.revision': 1 } },
      )
      expect((await app.request(base, post(reviewed))).status).toBe(409)
      const invite = { ...offered.offer.invite, revision: 1 }
      const confirmed = await confirm({ ...prepared.draft, invite })

      expect(await checked<Record<string, unknown>>(await app.request(offerPath))).toMatchObject({
        offer: { requestId: confirmed.id },
      })
      await checked(await app.request(`${base}/offer/dismiss`, post(invite)))
      expect(await checked<Record<string, unknown>>(await app.request(offerPath))).toEqual({})
      expect(
        (await agentConversations().findOne({ sessionId: task }))?.inputRequests?.[0]?.status,
      ).toBe('open')
    }, 30_000)

    test('a missing critique yields a partial result; review persists evidence before one counter-round', async () => {
      const { id } = await confirm()

      await step(id, answer(opinion))
      await step(id, answer(opinion))
      await step(id, answer({}))
      expect(await step(id, answer(result))).toMatchObject({
        status: 'partial',
        result,
        missing: ['critic'],
      })
      const criterion = {
        question: 'Will we meet the floor?',
        source: 'Seller inputs',
        minimumMarginCents: 400_000,
      }
      const review = await checked<CouncilRequest>(
        await app.request(`${base}/${id}/review`, post({ version: 1, criterion })),
      )

      expect(review).toMatchObject({
        version: 2,
        status: 'awaiting_evidence',
        callsUsed: 0,
        evidence: { criterion, status: 'pending' },
      })
      expect(review.evidence?.observation).toBeUndefined()
      expect((await getCouncil(scope, id, 1)).result).toEqual(result)
      const observation = { units: 134, unitRevenueCents: 9_000, unitCostCents: 6_000 }
      const evidencePath = `${base}/${id}/evidence`
      const observed = await checked<CouncilRequest>(
        await app.request(evidencePath, post({ version: 2, observation })),
      )

      expect(observed.evidence).toMatchObject({
        status: 'calculated',
        marginCents: 402_000,
        meetsMinimum: true,
        agreedAt: review.evidence?.agreedAt,
      })
      expect((await app.request(evidencePath, post({ version: 2, observation }))).status).toBe(409)
      const reply = { position: 'changed', reason: 'The margin reaches the target at that volume.' }

      await step(id, answer(reply))
      await step(id, answer(reply))
      expect(await step(id, answer(result))).toMatchObject({
        status: 'partial',
        result,
        callsUsed: 3,
        replies: { a: reply, b: reply },
        missing: ['critic'],
      })
    }, 30_000)

    test('turning off and closing open requests prevents further attempts', async () => {
      const { id } = await confirm()
      const pending = await reviewedDraft({ decisionId: 'disabled' })

      await checked(await app.request(`${base}/settings`, post({ enabled: false }, 'PUT')))
      expect((await step(id, answer(opinion))).callsUsed).toBe(1)
      await checked(
        await app.request(`${base}/settings`, post({ enabled: false, stopOpen: true }, 'PUT')),
      )
      expect((await step(id, answer(opinion))).status).toBe('stopped')
      expect((await app.request(base, post(pending))).status).toBe(409)
      expect((await load(id)).current.attempts).toEqual(['opinion_a'])
    })
  },
)

test('the reviewed material keeps its words when an Agent is named after the subject', () => {
  const now = new Date()
  const { question: _question, participantIds: _ids, ...material } = draft
  const round: CouncilRound = {
    version: 1,
    mode: 'standard',
    status: 'running',
    draft: { ...material, question: 'Vale aumentar as vendas com 10% de desconto?' },
    participants: [
      { botId: first, name: 'Vendas', summary: 'Vendas e negociação', model: 'm' },
      { botId: second, name: 'Agenda', summary: 'Prazos', model: 'm' },
    ],
    routeId: 'route',
    createdAt: now,
    statusSince: now,
    deadlineAt: now,
    attempts: [],
    opinions: {
      a: { ...opinion, proposal: 'As vendas sobem com o desconto.' },
      b: { ...opinion, proposal: 'Agenda recomenda esperar. A agenda está cheia.' },
    },
    interruptionUnconfirmed: false,
  }
  const sent = JSON.parse(councilModelInput(round, 'critic').user) as {
    question: string
    opinions: { proposal: string }[]
  }

  expect(sent.question).toBe('Vale aumentar as vendas com 10% de desconto?')
  expect(sent.opinions.map(({ proposal }) => proposal)).toEqual([
    'As vendas sobem com o desconto.',
    '[name] recomenda esperar. A agenda está cheia.',
  ])

  const lines = {
    ...round,
    draft: { ...round.draft, question: 'Contexto:\nVendas caem?' },
    opinions: { ...round.opinions, a: { ...opinion, proposal: 'Vendas sobem com desconto.' } },
  }
  const read = JSON.parse(councilModelInput(lines, 'critic').user) as typeof sent

  expect(read.opinions[0]?.proposal).toBe('Vendas sobem com desconto.')
  expect(read.opinions[1]?.proposal).toContain('[name]')
})

test('margin arithmetic and externally reported thresholds have different evidence levels', () => {
  const at = new Date('2026-01-01T01:00:00Z')
  const pending = {
    status: 'pending' as const,
    agreedAt: '2026-01-01T00:00:00Z',
    criterion: { question: 'Meet the floor?', minimumMarginCents: 400_000, source: 'Budget' },
  }
  const observation = { units: 133, unitRevenueCents: 9_000, unitCostCents: 6_000 }

  expect(observeCouncilEvidence(pending, observation, at)).toMatchObject({
    status: 'calculated',
    meetsMinimum: false,
    marginCents: 399_000,
  })
  expect(observeCouncilEvidence(pending, { reason: 'stale' }, at)).toMatchObject({
    status: 'not_verified',
  })
  expect(
    observeCouncilEvidence(
      {
        ...pending,
        criterion: {
          kind: 'threshold',
          question: 'Light enough?',
          source: 'Scale',
          operator: 'lte',
          threshold: 20,
          metric: 'Weight',
          unit: 'kg',
        },
      },
      { value: 19 },
      at,
    ),
  ).toMatchObject({ status: 'reported', meetsMinimum: true })
})
