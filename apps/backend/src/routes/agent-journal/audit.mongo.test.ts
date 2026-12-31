// Modified by Guilherme Vasques Ltda for Mexerica. See NOTICE.
import { afterAll, beforeAll, beforeEach, describe, expect, test } from 'bun:test'
import { Hono } from 'hono'
import { MongoClient, ObjectId } from 'mongodb'

import { config } from '@/config'
import { journalPlanDecision, journalTurnTools } from '@/lib/agent/journal-capture'
import { parseToolUpdate } from '@/lib/claude-code-preview/preview-agent-update'
import { AppError, errorHandler } from '@/lib/errors'
import { JournalWriter } from '@/lib/journal'
import { useDb } from '@/lib/test/doubles/db'
import { journalDomain } from '@/mexerica/team-data/origin/journal'

import type { NuphosTeamDoc } from '@/lib/identity/shared'
import type { JournalDoc } from '@/lib/journal'
import type { ComplianceExportBundle } from '@/lib/journal/compliance-export'
import type { Manifest, Target } from '@/mexerica/team-data/origin/types'
import type { AuthVariables } from '@/middleware/auth'
import type { DatabaseConnection } from '@/models'
import type { ConnectionVariables } from '@/routes/database-connections/shared'
import type { Collection, Db } from 'mongodb'

const uri = process.env.TEST_MONGODB_URI
const useFixtureDb = useDb({})
const owner = new ObjectId()
const reviewer = new ObjectId()
const team = new ObjectId()
const otherTeam = new ObjectId()
const connectionId = new ObjectId()
const ownerId = owner.toHexString()
const reviewerId = reviewer.toHexString()
const teamId = team.toHexString()
const otherTeamId = otherTeam.toHexString()
const role = { owner: 'EDITOR', reviewer: 'ADMINISTRATOR' } as const
const connection = {
  _id: connectionId,
  teamId: team,
  engine: 'mongodb',
  access: { memberAllowList: [ownerId, reviewerId] },
} as DatabaseConnection

describe.skipIf(!uri)('audit journal against MongoDB', () => {
  let client: MongoClient | undefined
  let database: Db
  let app: Hono<{ Variables: AuthVariables }>
  let decisions: Hono<{ Variables: ConnectionVariables }>
  let auditEvents: Collection<JournalDoc>

  beforeAll(async () => {
    client = new MongoClient(uri!, { serverSelectionTimeoutMS: 2000 })
    database = client.db(`audit_journal_test_${new ObjectId().toHexString()}`)
    auditEvents = database.collection<JournalDoc>('agent_journal')
    useFixtureDb({ db: () => database })

    const [list, detail, download, decline] = await Promise.all([
      import('./list'),
      import('./session'),
      import('./export'),
      import('@/routes/database-connections/changes-decline'),
    ])

    app = new Hono<{ Variables: AuthVariables }>()
    app.use('*', async (c, next) => {
      const actor = c.req.header('x-fixture-actor')

      if (!actor) throw new AppError(401, 'unauthorized', 'Authentication required')
      c.set('userId', actor)
      await next()
    })
    app.onError(errorHandler)
    list.registerAgentJournalListRoute(app)
    download.registerAgentJournalExportRoute(app)
    detail.registerAgentJournalSessionRoute(app)

    decisions = new Hono<{ Variables: ConnectionVariables }>()
    decisions.use('*', async (c, next) => {
      const isOwner = c.req.header('x-fixture-actor') === ownerId

      c.set('userId', isOwner ? ownerId : reviewerId)
      c.set('teamRole', isOwner ? role.owner : role.reviewer)
      c.set('databaseConnection', connection)
      await next()
    })
    decisions.onError(errorHandler)
    decisions.route('/', decline.databaseConnectionChangeDeclineRoutes)

    const now = new Date()

    await database.collection('teams').insertMany([
      {
        _id: team,
        ownerID: reviewer,
        createdAt: now,
        members: [
          { userId: owner, role: role.owner },
          { userId: reviewer, role: role.reviewer },
        ],
      },
      {
        _id: otherTeam,
        ownerID: reviewer,
        createdAt: now,
        members: [{ userId: reviewer, role: role.reviewer }],
      },
    ])
    await database.collection('agent_conversations').insertMany([
      { sessionId: 'shared', userId: ownerId, teamId, generalAccess: 'view', title: 'Fixture' },
      { sessionId: 'private', userId: reviewerId, teamId, generalAccess: 'none' },
      { sessionId: 'elsewhere', userId: reviewerId, teamId: otherTeamId, generalAccess: 'none' },
    ])
  })

  beforeEach(() => {
    useFixtureDb({ db: () => database })
  })

  afterAll(async () => {
    try {
      if (client) await database.dropDatabase()
    } finally {
      await client?.close()
    }
  })

  const get = (path: string, actor = reviewerId) =>
    app.request(path, { headers: { 'x-fixture-actor': actor } })

  const reject = (actor: string) =>
    decisions.request('/changes/1/reject', {
      method: 'POST',
      headers: { 'content-type': 'application/json', 'x-fixture-actor': actor },
      body: '{}',
    })

  test('stores a rejected Plan decision and lists and exports the same UTC interval', async () => {
    const now = new Date()
    const query = `scope=team&teamId=${teamId}`

    await database.collection('plans').insertOne({
      createdBy: ownerId,
      teamId,
      sourceConversationId: 'shared',
      number: 1,
      title: 'Fixture plan',
      steps: [],
      actions: [{ type: 'mongodb.change', connectionId: connectionId.toHexString(), events: [] }],
      status: 'proposed',
      createdAt: now,
      updatedAt: now,
    })

    expect((await app.request(`/?${query}`)).status).toBe(401)
    expect(await (await get(`/?${query}`)).json()).toMatchObject({ conversations: [] })
    expect((await reject(ownerId)).status).toBe(403)
    expect(await auditEvents.countDocuments()).toBe(0)
    expect((await reject(reviewerId)).status).toBe(200)
    expect((await reject(reviewerId)).status).toBe(409)
    expect(await auditEvents.countDocuments()).toBe(1)

    const written = (await auditEvents.findOne({ sessionId: 'shared' }))!

    expect(written).toMatchObject({
      type: 'user_approval',
      actor: { userId: reviewerId, teamId },
      payload: { planNumber: 1, decision: 'rejected' },
    })
    expect(written.contentHot).toBeUndefined()
    const rejected = await database.collection<{ rejectedAt: Date }>('plans').findOne({
      number: 1,
      teamId,
    })
    const decision = {
      number: 1,
      sourceConversationId: 'shared',
      rejectedAt: rejected?.rejectedAt.toISOString(),
    }

    await journalPlanDecision(decision, { userId: reviewerId, teamId }, 'rejected')
    expect(await auditEvents.countDocuments()).toBe(1)
    expect(await (await get(`/shared?${query}`, ownerId)).json()).toMatchObject({
      integrity: { level: 'live', chainOk: true, eventCount: 1 },
    })

    const toInSaoPaulo = new Date(Date.parse(written.ts) - 3 * 60 * 60 * 1000)
      .toISOString()
      .replace('Z', '-03:00')
    const sameInstant = `from=${encodeURIComponent(written.ts)}&to=${encodeURIComponent(toInSaoPaulo)}`

    expect(await (await get(`/export?${query}&${sameInstant}`, ownerId)).json()).toMatchObject({
      filters: { from: written.ts, to: written.ts },
      selection: { sessionCount: 1, agentEventCount: 1 },
      sessions: [{ sessionId: 'shared' }],
    })
    expect(await (await get(`/?${query}&${sameInstant}`, ownerId)).json()).toMatchObject({
      conversations: [{ sessionId: 'shared', eventCount: 1, mutationCount: 0 }],
    })
    expect(
      await (await get(`/?${query}&${sameInstant}&view=events`, ownerId)).json(),
    ).toMatchObject({
      events: [{ eventId: written.eventId }],
    })
    expect(await (await get(`/?${query}&mutationsOnly=true`)).json()).toMatchObject({
      conversations: [],
    })
    expect(await (await get(`/export?scope=mine&teamId=${teamId}`, ownerId)).json()).toMatchObject({
      selection: { sessionCount: 0, agentEventCount: 0 },
    })
    expect(await (await get(`/?scope=team&teamId=${otherTeamId}`)).json()).toMatchObject({
      conversations: [],
    })
    expect((await get(`/?${query}&from=not-a-date`)).status).toBe(400)
    const reversed = 'from=2026-12-22T00%3A00%3A00Z&to=2026-12-21T00%3A00%3A00Z'

    expect((await get(`/?${query}&${reversed}`)).status).toBe(400)
  })

  test("lists what a Bot ran, and only its tool's name to who may not open the chat", async () => {
    const step = {
      toolCallId: 'call-1',
      toolName: 'npm test',
      input: { command: 'npm test' },
      output: 'ok',
    }
    const update = parseToolUpdate('call-1', {
      sessionUpdate: 'tool_call',
      title: 'npm test',
      status: 'completed',
      _meta: { claudeCode: { toolName: 'Bash' } },
    })

    if (update.kind !== 'tool') throw new Error('not a tool update')
    for (const conversationId of ['shared', 'private']) {
      const journal = journalTurnTools(
        {
          userId: reviewerId,
          teamId,
          conversationId,
          requestId: `turn-${conversationId}`,
          streamId: 'stream',
          modelId: '',
        },
        () => [step],
      )

      journal.tool(update)
      await journal.end()
    }

    const query = `scope=team&teamId=${teamId}&mutationsOnly=true`
    const { conversations } = (await (await get(`/?${query}`, ownerId)).json()) as {
      conversations: { sessionId: string; mutationCount: number }[]
    }

    expect(new Set(conversations.map(({ sessionId }) => sessionId))).toEqual(
      new Set(['private', 'shared']),
    )
    expect(conversations.map(({ mutationCount }) => mutationCount)).toEqual([1, 1])
    const { events } = (await (await get(`/?${query}&view=events`, ownerId)).json()) as {
      events: { sessionId: string; payload: Record<string, unknown> }[]
    }
    const payloadOf = (id: string) => events.find(({ sessionId }) => sessionId === id)?.payload

    expect(payloadOf('shared')).toMatchObject({ inputRedacted: '{"command":"npm test"}' })
    expect(payloadOf('private')).toEqual({ toolName: 'Bash' })
  })

  test('opens, lists and exports a chat whose oldest rows expired and a past member was erased', async () => {
    const sessionId = 'aged'
    const gone = new ObjectId().toHexString()
    const writer = new JournalWriter(auditEvents)
    const days = config.journal.hotRetentionDays

    await database.collection('agent_conversations').insertOne({
      sessionId,
      userId: ownerId,
      teamId,
      generalAccess: 'view',
      title: 'Aged',
    })
    config.journal.hotRetentionDays = 30
    try {
      for (const [index, userId] of [ownerId, ownerId, gone, ownerId].entries())
        await writer.append({
          eventId: `tool_call_intent|${sessionId}|${String(index)}`,
          type: 'tool_call_intent',
          actor: { userId, teamId },
          session: {
            conversationId: sessionId,
            requestId: null,
            streamId: null,
            toolCallId: null,
            modelId: null,
          },
          payload: { toolName: 'Bash' },
        })
      await auditEvents.deleteOne({ sessionId, seq: 1 })
      const [erase] = journalDomain('account').effects!(
        { kind: 'account', id: gone, oid: new ObjectId(gone) } as Target,
        {} as Manifest,
      )

      expect(await erase!.run()).toBe(true)
      const query = `scope=team&teamId=${teamId}`
      const opened = (await (await get(`/${sessionId}?${query}`, ownerId)).json()) as {
        events: { seq: number }[]
        integrity: Record<string, unknown>
      }

      expect(opened.events.map(({ seq }) => seq)).toEqual([2, 4])
      expect(opened.integrity).toMatchObject({
        chainOk: true,
        eventCount: 2,
        verifiedThroughSeq: 4,
        level: 'live',
      })
      expect(await (await get(`/?${query}`, ownerId)).json()).toMatchObject({ retentionDays: 30 })
      const listed = (await (await get(`/?${query}&view=events`, ownerId)).json()) as {
        events: { sessionId: string }[]
        retentionDays: number
      }

      expect(listed.retentionDays).toBe(30)
      expect(listed.events.filter((event) => event.sessionId === sessionId)).toHaveLength(2)
      expect(JSON.stringify(listed)).not.toContain('expiresAt')
      const bundle = (await (
        await get(`/export?${query}&sessionId=${sessionId}`, ownerId)
      ).json()) as ComplianceExportBundle

      expect(bundle.selection.agentEventCount).toBe(2)
      expect(bundle.sessions[0]?.integrity).toMatchObject({
        chainOk: true,
        startsAfter: { seq: 1 },
        erased: [{ seq: 3 }],
      })
      expect(JSON.stringify([opened, listed, bundle])).not.toContain(gone)
    } finally {
      config.journal.hotRetentionDays = days
    }
  })

  test('keeps private tasks out of another member’s export and switches team scope', async () => {
    for (const [session, decisionTeam] of [
      ['private', teamId],
      ['elsewhere', otherTeamId],
    ] as const) {
      await journalPlanDecision(
        { number: 2, sourceConversationId: session, rejectedAt: new Date().toISOString() },
        { userId: reviewerId, teamId: decisionTeam },
        'rejected',
      )
    }

    expect(
      await auditEvents.countDocuments({
        type: 'user_approval',
        sessionId: { $in: ['private', 'elsewhere'] },
      }),
    ).toBe(2)
    expect((await get(`/private?teamId=${teamId}`, ownerId)).status).toBe(404)

    const exportedSessions = async (scopeTeamId: string, actor: string) => {
      const response = await get(`/export?scope=team&teamId=${scopeTeamId}`, actor)

      expect(response.status).toBe(200)
      const bundle = (await response.json()) as ComplianceExportBundle

      return bundle.sessions.map(({ sessionId }) => sessionId)
    }
    const memberSessions = await exportedSessions(teamId, ownerId)
    const reviewerSessions = await exportedSessions(teamId, reviewerId)

    expect(memberSessions).not.toContain('private')
    expect(memberSessions).not.toContain('elsewhere')
    expect(reviewerSessions).toContain('private')
    expect(reviewerSessions).not.toContain('elsewhere')
    expect(await exportedSessions(otherTeamId, reviewerId)).toEqual(['elsewhere'])

    await database
      .collection<NuphosTeamDoc>('teams')
      .updateOne({ _id: team }, { $pull: { members: { userId: owner } } })
    expect((await get(`/?scope=team&teamId=${teamId}`, ownerId)).status).toBe(400)
    expect((await get(`/export?scope=team&teamId=${teamId}`, ownerId)).status).toBe(400)
  })
})
