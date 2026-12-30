import { randomUUID } from 'node:crypto'

import { afterAll, beforeAll, describe, expect, spyOn, test } from 'bun:test'
import { Hono } from 'hono'
import { ObjectId } from 'mongodb'

import { config } from '@/config'
import { getSessionBypass } from '@/lib/agent/auto-mode/store'
import { agentConversations, agentMessages } from '@/lib/agent/db/shared'
import * as admission from '@/lib/agent/run-admission'
import * as runStore from '@/lib/agent/run-store'
import { taskReports } from '@/lib/agent/task-reports'
import { nuphosToolsMcp, toolsHash } from '@/lib/claude-code-preview/nuphos-tools-mcp'
import { resolvePreviewToolContext } from '@/lib/claude-code-preview/preview-tool-context-resolve'
import { DISPATCH_TOOL } from '@/lib/claude-code-preview/preview-tools/antigravity-dispatcher'
import { mergeToolHandlers } from '@/lib/claude-code-preview/preview-tool-context'
import { closeDb, connectDb, db } from '@/lib/db'
import { errorHandler } from '@/lib/errors'
import { useConversationChatRoute } from '@/lib/test/doubles/conversation-chat-route'
import { isEmptyCredentialAccess } from '@/routes/agent/credential-access'

import { EAGER_TOOLS } from '../lean-tools'
import { BERGA_TEAM_DATA } from '../team-data/berga-data'

import { recoverBergaDispatch } from './dispatch'
import { withBergaFullAccess } from './full-access-test-support'
import { refuseExecution } from './permission'
import { listBergaProposals, proposeBerga } from './proposals'
import { createBergaRoutes } from './routes'
import { setupBergaIndexes } from './setup'
import { leaderTools } from './tools'
import { towerPage } from './tower'

import type { TeamAuthVariables } from '@/middleware/auth'

const team = new ObjectId()
const owner = new ObjectId()
const teammate = new ObjectId()
const scope = { teamId: team.toHexString(), userId: owner.toHexString() }
const actor = { ...scope, sessionId: randomUUID(), locale: 'pt-BR' }
const other = { ...scope, userId: new ObjectId().toHexString() }
const now = new Date()
const row = (title: string) => ({
  ...scope,
  sessionId: randomUUID(),
  title,
  createdAt: now,
  lastActiveAt: now,
  firstMessage: 'secret',
  messageCount: 1,
})

function appFor(
  auth: Partial<TeamAuthVariables> = {},
  requestPause: boolean | 'resume-only' = false,
) {
  const app = new Hono<{ Variables: TeamAuthVariables }>()

  app.onError(errorHandler)
  app.use('*', async (c, next) => {
    c.set('sessionId', 'human')
    c.set('userId', scope.userId)
    c.set('teamId', scope.teamId)
    for (const [k, v] of Object.entries(auth)) c.set(k as keyof TeamAuthVariables, v)
    await next()
  })
  app.route('/berga', createBergaRoutes({ requestPause }))

  return app
}
const app = appFor()
const post = (body: unknown) => ({
  method: 'POST',
  headers: { 'Content-Type': 'application/json' },
  body: JSON.stringify(body),
})

const requestPath = (id: string) => `/berga/requests/${id}`
const towerControls = async (client: typeof app) =>
  (await (await client.request('/berga/tower')).json()) as {
    requestPause?: number
    requests: { id: string; pause?: { state: string; revision: number } }[]
  }

describe.skipIf(!process.env.TEST_MONGODB_URI)('BERGA team routes on the native stores', () => {
  // The team provider alone cannot place a new conversation without a signed-in computer.
  useConversationChatRoute({
    resolveNewConversationRuntime: () =>
      Promise.resolve({ agentRuntime: 'codex', runtimeId: 'rt_test', runtimeLabel: 'Test' }),
  })

  beforeAll(async () => {
    await connectDb()
    await setupBergaIndexes()
    await db()
      .collection('teams')
      .insertOne({
        _id: team,
        ownerID: owner,
        createdAt: now,
        name: 'Test',
        agentRuntime: 'codex',
        members: [
          { userId: owner, role: 'ADMINISTRATOR' },
          { userId: teammate, role: 'EDITOR' },
        ],
      })
  })

  afterAll(async () => {
    await Promise.all(BERGA_TEAM_DATA.map((entry) => entry.eraseTeam?.(scope.teamId)))
    await db().collection('teams').deleteOne({ _id: team })
    await taskReports().deleteMany(scope)
    await agentConversations().deleteMany({ teamId: scope.teamId })
    await agentMessages().deleteMany({ userId: scope.userId })
    await db().collection('auto_mode_authorizations').deleteMany({ userId: scope.userId })
    await closeDb()
  })

  test('the notices come in the language and the clock the app asked for', async () => {
    const reader = appFor({ userId: new ObjectId().toHexString() })
    const title = async (response: Response) =>
      ((await response.json()) as { items: { title: string }[] }).items.map((item) => item.title)
    const save = {
      ...post({ preferences: { email: true } }),
      method: 'PUT',
    }

    expect(await title(await reader.request('/berga/brief?lang=de&clock=24h', save))).toEqual([
      'E-Mail wird nicht beobachtet',
    ])
    expect(await title(await reader.request('/berga/brief?lang=pt-BR&clock=12h'))).toEqual([
      'E-mail sem acompanhamento',
    ])
    // An older app says nothing, and a value the server does not know changes nothing.
    for (const path of ['/berga/brief', '/berga/brief?lang=xx&clock=later'])
      expect(await title(await reader.request(path))).toEqual(['Email is not being watched'])
  })

  test('only a signed-in owner on a compatible deployment may pause and resume a request', async () => {
    const origin = row('Origin')
    const key = randomUUID()
    const path = `/berga/requests/${key}`
    const enabled = appFor({}, true)
    const collection = db().collection<{ _id: string; originSessionId: string }>(
      'mexerica_berga_requests',
    )
    const doc = {
      ...scope,
      _id: key,
      originSessionId: origin.sessionId,
      title: 'Review',
      status: 'running',
      slot: 0,
      createdAt: new Date(1),
      updatedAt: now,
      deadlineAt: new Date(Date.now() + 60000),
      steps: [
        {
          index: 0,
          botId: 'bot',
          status: 'starting',
          dependsOn: [],
          startingAt: new Date(),
          title: 'Check',
        },
        { index: 1, botId: 'bot', status: 'pending', dependsOn: [0], title: 'Review' },
      ],
    }

    await agentConversations().insertOne({ ...origin, metadata: { source: 'agent.berga' } })
    await collection.insertOne(doc)
    await collection.insertMany(
      Array.from({ length: 51 }, () => ({
        ...doc,
        _id: randomUUID(),
        createdAt: now,
        status: 'done',
      })),
    )
    try {
      expect(await (await enabled.request('/berga/capabilities')).json()).toMatchObject({
        requestPause: 1,
        council: 1,
        missedRequests: 1,
      })
      expect(await (await app.request('/berga/tower')).json()).not.toHaveProperty('requestPause')
      expect((await app.request(`${path}/pause`, post({ expectedRevision: 0 }))).status).toBe(404)
      expect((await app.request(`${path}/resume`, post({ expectedRevision: 1 }))).status).toBe(404)
      for (const auth of [
        { sessionId: undefined },
        { agentRun: true as const },
        { previewConversationOwnerUserId: owner.toHexString() },
        { cliToken: {} as TeamAuthVariables['cliToken'] },
      ])
        expect(
          (await appFor(auth, true).request(`${path}/pause`, post({ expectedRevision: 0 }))).status,
        ).toBe(403)
      for (const bad of [
        {},
        { expectedRevision: -1 },
        { expectedRevision: 0, userId: scope.userId },
      ])
        expect((await enabled.request(`${path}/pause`, post(bad))).status).toBe(400)
      for (const [action, revision] of [
        ['pause', 0],
        ['resume', 1],
      ] as const) {
        for (const auth of [other, { teamId: new ObjectId().toHexString() }])
          expect(
            (
              await appFor(auth, true).request(
                `${path}/${action}`,
                post({ expectedRevision: revision }),
              )
            ).status,
          ).toBe(404)
        const result = await enabled.request(
          `${path}/${action}`,
          post({ expectedRevision: revision }),
        )

        expect(result.status).toBe(200)
        expect(await result.json()).toMatchObject({
          revision: revision + 1,
          state: revision === 0 ? 'pausing' : 'running',
        })
        const page = await (await enabled.request('/berga/tower')).json()

        expect(page).toMatchObject({
          chat: { sessionId: origin.sessionId, responding: false },
          requestPause: 1,
          requests: expect.arrayContaining([
            expect.objectContaining({
              id: key,
              pause: expect.objectContaining({ revision: revision + 1 }),
            }),
          ]),
        })
      }
    } finally {
      await collection.deleteMany({ originSessionId: origin.sessionId })
      await agentConversations().deleteOne({ sessionId: origin.sessionId })
    }
  })

  test('maintenance keeps paused requests available without permitting new pauses or resuming on rollback', async () => {
    const enabled = appFor({}, true)
    const maintenance = appFor({}, 'resume-only')
    const origin = row('Origin')
    const collection = db().collection<{ _id: string; originSessionId: string }>(
      'mexerica_berga_requests',
    )
    const request = (slot: number) => ({
      ...scope,
      _id: randomUUID(),
      originSessionId: origin.sessionId,
      title: 'Review',
      status: 'running',
      slot,
      createdAt: now,
      updatedAt: now,
      deadlineAt: new Date(Date.now() + 60000),
      steps: [
        {
          index: 0,
          botId: 'bot',
          status: 'starting',
          dependsOn: [],
          startingAt: new Date(),
          title: 'Check',
        },
        { index: 1, botId: 'bot', status: 'pending', dependsOn: [0], title: 'Review' },
      ],
    })
    const live = request(0)
    const parked = request(1)
    const otherWork = request(2)

    parked.steps[0]!.status = 'done'
    await agentConversations().insertOne({ ...origin, metadata: { source: 'agent.berga' } })
    await collection.insertMany([live, parked, otherWork])
    try {
      for (const doc of [live, parked]) {
        const response = await enabled.request(
          `${requestPath(doc._id)}/pause`,
          post({ expectedRevision: 0 }),
        )

        expect(response.status).toBe(200)
      }
      expect(await (await maintenance.request('/berga/capabilities')).json()).toMatchObject({
        requestPause: 1,
      })
      const page = await towerControls(maintenance)

      expect(page.requestPause).toBe(1)
      expect(page.requests.find((r) => r.id === live._id)?.pause).toMatchObject({
        state: 'pausing',
        revision: 1,
      })
      expect(page.requests.find((r) => r.id === parked._id)?.pause).toMatchObject({
        state: 'paused',
        revision: 1,
      })
      expect(page.requests.find((r) => r.id === otherWork._id)).not.toHaveProperty('pause')
      expect(
        (
          await maintenance.request(
            `${requestPath(otherWork._id)}/pause`,
            post({ expectedRevision: 0 }),
          )
        ).status,
      ).toBe(404)
      for (const action of ['resume', 'stop']) {
        const foreign = appFor({ userId: teammate.toHexString() }, 'resume-only')

        expect(
          (
            await foreign.request(
              `${requestPath(live._id)}/${action}`,
              post(action === 'stop' ? {} : { expectedRevision: 1 }),
            )
          ).status,
        ).toBe(404)
      }
      expect(
        (
          await appFor({ agentRun: true }, 'resume-only').request(
            `${requestPath(live._id)}/resume`,
            post({ expectedRevision: 1 }),
          )
        ).status,
      ).toBe(403)
      expect((await towerControls(app)).requestPause).toBeUndefined()
      expect(
        (await app.request(`${requestPath(live._id)}/resume`, post({ expectedRevision: 1 })))
          .status,
      ).toBe(404)
      await recoverBergaDispatch()
      for (const client of [enabled, maintenance]) {
        const restored = await towerControls(client)

        expect(restored.requests.filter((r) => r.pause?.revision === 1)).toHaveLength(2)
      }
      const resume = `${requestPath(live._id)}/resume`

      expect(
        await (await maintenance.request(resume, post({ expectedRevision: 0 }))).json(),
      ).toMatchObject({ state: 'pausing' })
      expect(
        await (await maintenance.request(resume, post({ expectedRevision: 1 }))).json(),
      ).toMatchObject({ state: 'running', revision: 2 })
      expect(
        (await towerControls(maintenance)).requests.find((r) => r.id === live._id),
      ).not.toHaveProperty('pause')
      const stopped = await maintenance.request(`${requestPath(parked._id)}/stop`, post({}))

      expect(await stopped.json()).toMatchObject({ status: 'stopped' })
      expect(
        await (
          await maintenance.request(
            `${requestPath(parked._id)}/resume`,
            post({ expectedRevision: 1 }),
          )
        ).json(),
      ).toMatchObject({ state: 'stopped' })
      expect((await towerControls(maintenance)).requests.every((r) => !r.pause)).toBe(true)
      expect(
        (await towerControls(enabled)).requests.find((r) => r.id === otherWork._id)?.pause,
      ).toMatchObject({ state: 'running', revision: 0 })
    } finally {
      await collection.deleteMany({ originSessionId: origin.sessionId })
      await agentConversations().deleteOne({ sessionId: origin.sessionId })
    }
  })

  test('signed-in members only, no overrides or malformed cursors', async () => {
    for (const auth of [
      { sessionId: undefined },
      { agentRun: true as const },
      { previewConversationOwnerUserId: scope.userId },
    ]) {
      expect((await appFor(auth).request('/berga/capabilities')).status).toBe(403)
    }
    const ready = await withBergaFullAccess(false, () => app.request('/berga/capabilities'))
    const before = {
      berga: 1,
      ...(config.mexericaBergaRequiredReviewer ? { requiredReviewer: 1 } : {}),
      corrections: 1,
      autopilot: 1,
      autopilotAssisted: 1,
      autopilotSchedule: 1,
      autopilotAuto: 1,
      autopilotRules: 1,
      history: 1,
      actAlone: 1,
      director: 1,
      directorLessons: 1,
      council: 1,
      delegationGuide: 1,
      missedRequests: 1,
    }

    expect(ready.headers.get('cache-control')).toBe('private, no-store')
    expect(await ready.json()).toEqual(before)
    const full = await withBergaFullAccess(true, () => app.request('/berga/capabilities'))

    expect(await full.json()).toEqual({ ...before, botSections: 1 })
    expect((await app.request('/berga/tower?cursor=oops')).status).toBe(400)
    expect((await app.request('/berga/chat', post(other))).status).toBe(400)
    expect(
      (await app.request('/berga/autopilot/proposals/not-a-digest/dismiss', post({}))).status,
    ).toBe(400)
  })

  test('settings PUT returns the canonical conflict and GET refreshes the winning revision', async () => {
    const path = '/berga/autopilot/settings'
    const save = (revision: number) =>
      app.request(path, {
        ...post({ revision, scheduleEnabled: true, autonomousEnabled: true }),
        method: 'PUT',
      })

    for (const revision of [0, 1]) {
      const responses = await Promise.all([save(revision), save(revision)])

      expect(responses.map((response) => response.status).sort((a, b) => a - b)).toEqual([200, 409])
      const conflict = responses.find((response) => response.status === 409)

      expect(await conflict?.json()).toMatchObject({
        error: { code: 'berga_autopilot_settings_conflict' },
      })
      expect(await (await app.request(path)).json()).toMatchObject({
        revision: revision + 1,
        paused: false,
        scheduleEnabled: true,
        autonomousEnabled: true,
      })
      expect(await (await appFor(other).request(path)).json()).toMatchObject({
        revision: 0,
        paused: false,
      })
    }

    // Stale devices must still be able to stop checks and revoke consent concurrently.
    const stops = await Promise.all(
      [{ paused: true }, { autonomousEnabled: false }, { scheduleEnabled: false }].map((patch) =>
        app.request(path, { ...post({ revision: 1, ...patch }), method: 'PUT' }),
      ),
    )

    expect(stops.map((response) => response.status)).toEqual([200, 200, 200])
    expect(await (await app.request(path)).json()).toMatchObject({
      revision: 5,
      paused: true,
      scheduleEnabled: false,
      autonomousEnabled: false,
    })
  })

  test('the monthly question takes only keep or pause, and only while it is open', async () => {
    const path = '/berga/autopilot/review'
    const askedAt = '2026-12-22T12:00:00.000Z'

    for (const bad of [
      {},
      { askedAt, decision: 'delete' },
      { askedAt: 'soon', decision: 'keep' },
      { askedAt, decision: 'keep', userId: 'someone-else' },
    ])
      expect((await app.request(path, post(bad))).status).toBe(400)
    const closed = await app.request(path, post({ askedAt, decision: 'keep' }))

    expect(closed.status).toBe(409)
    expect(await closed.json()).toMatchObject({
      error: { code: 'berga_autopilot_review_closed' },
    })
  })

  test('the native personal conversation opens without a bot and is not a task', async () => {
    const open = async () => {
      const response = await app.request('/berga/chat', post({ locale: 'pt-BR' }))

      expect(response.status, await response.clone().text()).toBe(200)

      return response.json() as Promise<{ sessionId: string }>
    }
    const [one, two] = await Promise.all([open(), open()])

    expect(one.sessionId).toBeTruthy()
    expect(one).toEqual(two)
    const call = { toolCallId: 'tool', title: 'Bash' }

    await withBergaFullAccess(false, async () => {
      expect(await refuseExecution(one.sessionId, call)).toBe(true)
      expect(await refuseExecution(one.sessionId, call, { mcpToolName: 'berga_overview' })).toBe(
        false,
      )
      expect(await refuseExecution(one.sessionId, call, { mcpToolName: 'create_thread' })).toBe(
        true,
      )
      expect(await refuseExecution(randomUUID(), call)).toBe(false)
      const lookup = { toolCallId: 'tool', title: 'select:mcp__nuphos-tools__berga_overview' }

      expect(await refuseExecution(one.sessionId, lookup)).toBe(true)
      expect(await refuseExecution(one.sessionId, { ...lookup, name: 'ToolSearch' })).toBe(false)
    })
    // With full access its calls ask like a Bot's instead of being refused.
    await withBergaFullAccess(true, async () => {
      expect(await refuseExecution(one.sessionId, call)).toBe(false)
      expect(await refuseExecution(one.sessionId, call, { mcpToolName: 'create_thread' })).toBe(
        false,
      )
    })
    const result = await app.request('/berga/tower')

    expect(await result.json()).toMatchObject({ items: [], requests: [], bots: [], proposals: [] })
    const runs = spyOn(runStore, 'getActiveAgentRunsForSessions').mockImplementation(
      async (sessions) =>
        sessions.map(({ sessionId }) =>
          sessionId === one.sessionId
            ? {
                streamId: 'reply',
                actorUserId: owner.toHexString(),
                startedAt: null,
                channelIds: [],
                runtimeOwned: true,
              }
            : null,
        ),
    )

    try {
      const read = async (client = app) => (await client.request('/berga/tower')).json()
      const member = appFor({ userId: teammate.toHexString() })

      expect(await read()).toMatchObject({ chat: { sessionId: one.sessionId, responding: true } })
      expect(await read(member)).toMatchObject({ chat: null })
      expect(await towerPage(scope)).not.toHaveProperty('chat')
    } finally {
      runs.mockRestore()
    }
  })

  test('the native tool context allows a private owner request but rejects resumed mutations and shared turns', async () => {
    const { sessionId } = (await (
      await app.request('/berga/chat', post({ locale: 'pt-BR' }))
    ).json()) as { sessionId: string }
    const run = {
      streamId: 'stream',
      actorUserId: scope.userId,
      startedAt: '',
      channelIds: [] as string[],
    }
    const active = spyOn(admission, 'activeRunForSession').mockResolvedValue(run)
    const channels = spyOn(runStore, 'knownRunChannels').mockResolvedValue(run.channelIds)
    const action = { role: 'Test role', name: 'Test' }

    try {
      await agentConversations().updateOne(
        { sessionId },
        {
          $set: {
            'claudeCodePreviewContext.activeTurnOrigin': 'user',
            'claudeCodePreviewContext.activeTurnKey': 'turn',
            'claudeCodePreviewContext.ownerRequestId': 'owner-message',
          },
        },
      )
      const context = await resolvePreviewToolContext({ ...scope, sessionId })

      expect(context.bergaRole).toBe('leader')
      const { tools } = await nuphosToolsMcp(context)
      const overview = await tools.berga_overview!({})

      expect(overview.isError, JSON.stringify(overview.content)).not.toBe(true)
      const resumed = await nuphosToolsMcp({ ...context, ownerRequestId: undefined })

      expect((await resumed.tools.berga_propose_bot!(action)).isError).toBe(true)
      expect((await tools.berga_propose_bot!(action)).isError).not.toBe(true)
      const [proposal] = await listBergaProposals(scope)

      expect(proposal?.name).toBe('Test')
      await app.request(`/berga/proposals/${proposal!.id}/answer`, post({ accept: false }))
      run.channelIds.push('group')
      expect((await tools.berga_overview!({})).isError).toBe(true)
    } finally {
      active.mockRestore()
      channels.mockRestore()
    }
  })

  test('the Berga tool set follows MEXERICA_BERGA_FULL_ACCESS: a Bot’s tools and the leader’s, or the coordinator’s', async () => {
    const { sessionId } = (await (
      await app.request('/berga/chat', post({ locale: 'pt-BR' }))
    ).json()) as { sessionId: string }
    const context = await resolvePreviewToolContext({ ...scope, sessionId })
    const names = async (on: boolean) =>
      Object.keys((await withBergaFullAccess(on, () => nuphosToolsMcp(context))).tools)
    const full = await names(true)
    const coordinator = await names(false)
    const leader = [
      'berga_bots',
      'berga_delegate',
      'berga_director_lessons',
      'berga_director_settings',
      'berga_disk_space',
      'berga_overview',
      'berga_propose_bot',
      'berga_propose_loop_action',
      'berga_stop',
      'berga_tower',
      'mexerica_docs',
    ]

    expect(context.bergaRole).toBe('leader')
    for (const name of [...leader, 'list_agent_runtimes', 'request_user_decision']) {
      expect(full).toContain(name)
      expect(coordinator).toContain(name)
    }
    for (const name of ['create_thread', 'render_chart', 'memory_get', 'save_memory'])
      expect(full).toContain(name)
    expect(full).not.toContain('berga_consult')
    expect(coordinator).not.toContain('create_thread')
    expect(coordinator).not.toContain('render_chart')
    expect(full.length).toBeGreaterThan(coordinator.length)
    // Full access keeps the Berga to the person's own memories, as the coordinator.
    const { tools } = await withBergaFullAccess(true, () => nuphosToolsMcp(context))

    for (const [name, input] of [
      ['save_memory', { label: 'Save', scope: 'team', text: 'x', title: 'x', keywords: ['x'] }],
      ['memory_get', { label: 'Look', scope: 'team', query: 'x' }],
      ['memory_get', { label: 'Look', scope: 'personal', memoryId: 'm1' }],
    ] as const)
      expect(JSON.stringify(await tools[name]!(input))).toContain('Here:')
    // On with any runtime, the Bot tools stay behind the dispatcher (MEP-983).
    const declared = (
      await withBergaFullAccess(true, () => nuphosToolsMcp(context))
    ).surface.toolDefinitions.map((entry) => (entry as { name: string }).name)

    expect(declared).toEqual(expect.arrayContaining([...leader, DISPATCH_TOOL]))
    expect(declared).not.toContain('render_chart')
    expect(declared.length).toBeLessThanOrEqual(leader.length + EAGER_TOOLS.size + 1)
    // The same definitions whatever the turn, so the cache and the session survive.
    const hashes = new Set<string>()

    for (const turn of [
      {},
      { turnOrigin: 'trigger' as const },
      { ownerRequestId: undefined, turnKey: undefined, turnOrigin: undefined },
    ]) {
      const { surface } = await withBergaFullAccess(true, () =>
        nuphosToolsMcp({ ...context, ...turn }),
      )

      hashes.add(toolsHash(surface.toolDefinitions))
    }
    expect(hashes.size).toBe(1)
  })

  test('confirming the exact role creates one private bot, even on retry, with no inherited permissions', async () => {
    const action = { kind: 'bot' as const, role: 'Classify requests', name: 'Inbox' }
    const proposal = await proposeBerga(actor, 'turn', action)
    const path = `/berga/proposals/${proposal.id}/answer`

    expect(await proposeBerga(actor, 'turn', action)).toEqual(proposal)
    expect(await listBergaProposals(other)).toHaveLength(0)
    expect((await appFor(other).request(path, post({ accept: true }))).status).toBe(404)
    expect((await app.request(path, post({ accept: true, role: 'change' }))).status).toBe(400)
    expect(await agentConversations().countDocuments({ ...scope, avatar: { $exists: true } })).toBe(
      0,
    )
    const accept = () => app.request(path, post({ accept: true }))
    const replies = await Promise.all([accept(), accept()])

    expect(
      replies.some((r) => r.status === 200),
      JSON.stringify(await Promise.all(replies.map((r) => r.text()))),
    ).toBe(true)
    const { sessionId } = (await (await accept()).json()) as { sessionId: string }
    const bot = await agentConversations().findOne({ ...scope, sessionId })

    expect(await agentConversations().countDocuments({ ...scope, avatar: { $exists: true } })).toBe(
      1,
    )
    expect(bot).toMatchObject({
      title: action.name,
      instructions: action.role,
      generalAccess: 'none',
    })
    expect(bot?.credentialAccess?.githubInstallationIds).toEqual([])
    expect(isEmptyCredentialAccess(bot?.credentialAccess)).toBe(true)
    expect(await getSessionBypass(sessionId, scope.userId)).toBe(false)
    expect(await listBergaProposals(scope)).toHaveLength(0)
    expect((await app.request(path, post({ accept: false }))).status).toBe(409)
  })

  test('handoff preview is exact, private and a declined proposal cannot run', async () => {
    const target = row('Email')

    await agentConversations().insertOne({ ...target, avatar: '02' })
    const action = {
      kind: 'handoff' as const,
      title: 'Review',
      prompt: 'Check the draft.',
      botId: target.sessionId,
    }
    const suggestion = await proposeBerga(actor, 'forward', action)
    const path = `/berga/proposals/${suggestion.id}/answer`

    expect(suggestion.role).toBe('Review\n\nCheck the draft.')
    expect((await appFor({ agentRun: true }).request(path, post({ accept: true }))).status).toBe(
      403,
    )
    expect((await app.request(path, post({ accept: false }))).status).toBe(200)
    expect((await app.request(path, post({ accept: true }))).status).toBe(409)
    expect(await db().collection('mexerica_berga_requests').countDocuments(scope)).toBe(0)
  })

  test('pages native tasks, keeps bot ancestry and report receipts, never exposes private or archived work', async () => {
    const bot = { ...row('Specialist'), avatar: '01' }
    const task = { ...row('Result'), parentSessionId: bot.sessionId }
    const id = randomUUID()
    const projectId = randomUUID()
    const pull = {
      id: 'link',
      key: 'github:org/app#7',
      provider: 'github' as const,
      integrationId: '1',
      resourceId: '7',
      title: 'Fix',
      url: 'https://example.test/org/app/pull/7',
      state: 'open',
      repository: 'org/app',
      number: 7,
      linkedAt: now.toISOString(),
    }

    await db()
      .collection('mexerica_projects')
      .insertOne({ _id: projectId, teamId: scope.teamId, name: 'Site' } as never)

    await agentConversations().insertMany([
      bot,
      {
        ...task,
        taskReport: { id, status: 'ready', at: now, summary: 'OK' },
        mexericaProjectId: projectId,
        linkedResources: [pull],
      },
      { ...row('private'), ...other, generalAccess: 'none' },
      { ...row('archived'), archivedAt: now },
      ...Array.from({ length: 85 }, (_, i) => row(String(i))),
    ])
    await taskReports().insertOne({
      ...scope,
      _id: id,
      sessionId: task.sessionId,
      parentSessionId: bot.sessionId,
      reportId: id,
      createdAt: now,
      deliveredAt: now,
      status: 'ready',
      summary: 'OK',
    })
    const first = await towerPage(scope)
    const last = await towerPage(scope, first.nextCursor!)
    const items = [...first.items, ...last.items]

    expect(first.nextCursor).toBeTruthy()
    expect(new Set(items.map((item) => item.sessionId)).size).toBe(86)
    expect(items.find((item) => item.sessionId === task.sessionId)).toMatchObject({
      source: 'bot',
      botId: bot.sessionId,
      status: 'ready',
      reportDelivery: 'delivered',
      project: { id: projectId, name: 'Site' },
      prs: [{ number: 7, state: 'open', url: pull.url, repo: 'org/app' }],
    })
    expect(JSON.stringify(items)).not.toContain('secret')
    expect(last.nextCursor).toBeNull()
    // berga_tower reads exactly these pages, from the owner's own private Berga turn.
    const { sessionId } = (await (
      await app.request('/berga/chat', post({ locale: 'en' }))
    ).json()) as { sessionId: string }

    await agentConversations().updateOne(
      { sessionId },
      {
        $set: {
          'claudeCodePreviewContext.activeTurnOrigin': 'user',
          'claudeCodePreviewContext.activeTurnKey': 'turn',
        },
      },
    )
    const run = { streamId: 'stream', actorUserId: scope.userId, startedAt: '', channelIds: [] }
    const active = spyOn(admission, 'activeRunForSession').mockResolvedValue(run)
    const channels = spyOn(runStore, 'knownRunChannels').mockResolvedValue([])

    try {
      const context = await resolvePreviewToolContext({ ...scope, sessionId })
      const leader = mergeToolHandlers(leaderTools(), context)
      const expected = await towerPage(scope)
      const page = await leader.berga_tower!({})
      const next = await leader.berga_tower!({ cursor: expected.nextCursor! })
      const ready = [
        await leader.berga_tower!({ status: 'ready' }),
        await leader.berga_tower!({ cursor: expected.nextCursor!, status: 'ready' }),
      ].flatMap(
        (result) =>
          (result.structuredContent as { items: { sessionId: string; status: string }[] }).items,
      )

      expect(page.structuredContent).toEqual(JSON.parse(JSON.stringify(expected)))
      expect(next.structuredContent).toEqual(
        JSON.parse(JSON.stringify(await towerPage(scope, expected.nextCursor!))),
      )
      expect(ready).toMatchObject([{ sessionId: task.sessionId, status: 'ready' }])
      expect(JSON.stringify([page, next])).not.toContain('secret')
    } finally {
      active.mockRestore()
      channels.mockRestore()
    }
  })

  test('concurrent POST /autopilot/diagnose classifies an idle private task only once', async () => {
    const idleAt = new Date(Date.now() - 15 * 60_000)
    const sessionId = randomUUID()

    await agentConversations().insertOne({
      ...scope,
      sessionId,
      title: 'Concurrent diagnose task',
      firstMessage: 'hello',
      messageCount: 2,
      generalAccess: 'none',
      metadata: { source: 'app' },
      createdAt: idleAt,
      lastActiveAt: idleAt,
    })
    await agentMessages().insertMany([
      {
        sessionId,
        userId: scope.userId,
        messageId: 'h-concurrent',
        index: 0,
        role: 'user',
        parts: [{ type: 'text', text: 'Run checks' }],
        metadata: {
          version: 1,
          sender: { type: 'user', id: scope.userId, displayName: 'Owner' },
          source: 'nuphos',
          sentAt: idleAt.toISOString(),
        },
        createdAt: idleAt,
        updatedAt: idleAt,
      },
      {
        sessionId,
        userId: scope.userId,
        messageId: 'a-concurrent',
        index: 1,
        role: 'assistant',
        parts: [{ type: 'text', text: 'Should I run tests?' }],
        createdAt: idleAt,
        updatedAt: idleAt,
      },
    ])
    let calls = 0
    const routed = new Hono<{ Variables: TeamAuthVariables }>()

    routed.onError(errorHandler)
    routed.use('*', async (c, next) => {
      c.set('sessionId', 'human')
      c.set('userId', scope.userId)
      c.set('teamId', scope.teamId)
      await next()
    })
    routed.route(
      '/berga',
      createBergaRoutes({
        autopilot: {
          classify: async () => {
            calls += 1
            await new Promise((resolve) => setTimeout(resolve, 40))

            return {
              verdict: 'nudge',
              reasonCode: 'awaiting_confirmation',
              summary: 'Paused waiting to run tests.',
              suggestedReply: 'Yes, run tests.',
              confidence: 'high',
            }
          },
        },
      }),
    )
    const [r1, r2] = await Promise.all([
      routed.request('/berga/autopilot/diagnose', post({ locale: 'en' })),
      routed.request('/berga/autopilot/diagnose', post({ locale: 'en' })),
    ])

    expect(r1.status).toBe(200)
    expect(r2.status).toBe(200)
    expect(calls).toBe(1)
  })
})
