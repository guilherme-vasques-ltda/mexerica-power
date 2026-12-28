import { randomUUID } from 'node:crypto'

import { afterAll, beforeAll, describe, expect, test } from 'bun:test'
import { Hono } from 'hono'

import { config } from '@/config'
import { agentConversations, getConversation } from '@/lib/agent/db'
import { pendingKey, localQueues } from '@/lib/agent/pending-messages'
import { installQueuedTurnStarter } from '@/lib/agent/session-released'
import { closeDb, connectDb } from '@/lib/db'
import { AppError } from '@/lib/errors'
import { projects } from '@/mexerica/projects/store'
import { LINEAR_TEAM_DATA } from '@/mexerica/team-data/linear-data'

import { setAccountBot } from './grants'
import { createLinearRoutes } from './routes'
import { linearItemLinks } from './store'
import { verifyExistingTaskLinks, verifyTaskTool } from './task-checks.fixture'
import {
  verifyArchivedTask,
  verifyTaskBotPermissions,
  verifyTaskRoles,
} from './task-permissions.fixture'
import { previewLinearTask, confirmLinearTask } from './task-service'
import { cleanTaskFixtures, taskFixture } from './task.fixture'

import type { AuthVariables } from '@/lib/identity/request-variables'

type Fixture = Awaited<ReturnType<typeof taskFixture>>
type Vars = { Variables: AuthVariables & { teamId: string } }

async function draftFor(f: Fixture, accountId = f.source.accountId) {
  const preview = await previewLinearTask(f.owner, { ...f.source, accountId }, f)

  if (preview.kind !== 'draft') throw new Error('Expected a new draft')

  return {
    preview,
    input: {
      accountId,
      draft: preview.draft,
      projectId: f.projectId,
      botId: f.botId,
      request: 'My edited request',
      moveIssue: true,
    },
  }
}

function routes(f: Fixture) {
  const app = new Hono<Vars>()

  app.onError((error, c) => {
    if (error instanceof AppError) return c.json({ code: error.code }, error.status as 400)
    throw error
  })
  app.use('*', async (c, next) => {
    c.set('userId', f.owner.userId)
    c.set('teamId', f.owner.teamId)
    if (!c.req.header('x-test-signed-out')) c.set('sessionId', 'signed-in')
    if (c.req.header('x-test-agent')) c.set('agentRun', true)
    await next()
  })
  app.route('/', createLinearRoutes(f).team)

  return app
}

describe.skipIf(!process.env.TEST_MONGODB_URI)('confirmed Linear Task', () => {
  const redis = config.redis.enabled
  const migrate = config.migrateResourceLinks
  const runtime = config.claudeCodePreview.developmentRuntimeEndpoint
  const settings = { ...config.byos.linear }
  const encryptionKey = process.env.LINEAR_TOKEN_ENCRYPTION_KEY

  beforeAll(async () => {
    if (
      config.mongoUri !== process.env.TEST_MONGODB_URI ||
      !/^nuphos_test(?:_|$)/u.test(config.mongoDb)
    )
      throw new Error('Use an isolated nuphos_test database')
    // Another suite in this process may leave it on, and the queued Task would start its own turn.
    installQueuedTurnStarter(null)
    config.redis.enabled = false
    config.migrateResourceLinks = false
    process.env.LINEAR_TOKEN_ENCRYPTION_KEY = 'b'.repeat(64)
    config.claudeCodePreview.developmentRuntimeEndpoint = {
      url: 'wss://runtime.example.invalid/acp',
      authKey: 'synthetic',
    }
    Object.assign(config.byos.linear, { encryptionKey: 'b'.repeat(64), encryptionKeyId: 'default' })
    await connectDb()
  })

  afterAll(async () => {
    await cleanTaskFixtures()
    config.redis.enabled = redis
    config.migrateResourceLinks = migrate
    config.claudeCodePreview.developmentRuntimeEndpoint = runtime
    if (encryptionKey === undefined) delete process.env.LINEAR_TOKEN_ENCRYPTION_KEY
    else process.env.LINEAR_TOKEN_ENCRYPTION_KEY = encryptionKey
    Object.assign(config.byos.linear, settings)
    await closeDb()
  })

  test('the signed-in route advertises an additive capability and previews without creating or changing anything', async () => {
    const f = await taskFixture()
    const app = routes(f)
    const status = await app.request('/')
    const post = (extra: Record<string, string> = {}, source: unknown = f.source) =>
      app.request('/task/preview', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json', ...extra },
        body: JSON.stringify(source),
      })

    expect(await status.json()).toMatchObject({
      version: 1,
      capabilities: { links: true, linkedTask: 1 },
    })
    for (const mode of ['x-test-agent', 'x-test-signed-out'])
      expect((await post({ [mode]: '1' })).status).toBe(403)
    expect((await post({}, { ...f.source, description: 'Untrusted' })).status).toBe(400)
    const response = await post()
    const preview = await response.json()

    expect(response.status).toBe(200)
    expect(response.headers.get('cache-control')).toBe('no-store')
    expect(preview).toMatchObject({
      kind: 'draft',
      audience: 'only-you',
      moveIssue: true,
      identifier: f.issue.identifier,
      projects: [{ id: f.projectId, name: 'Project' }],
      bots: [{ id: f.botId, name: 'Bot' }],
    })
    expect(JSON.stringify(preview)).not.toContain('Private issue')
    expect(await linearItemLinks().countDocuments({ teamId: f.owner.teamId })).toBe(0)
    expect(await agentConversations().countDocuments({ teamId: f.owner.teamId })).toBe(2)
    expect(f.queries).toEqual([
      { name: 'LinearTaskIssue', variables: { id: f.issue.identifier, details: false } },
    ])
  })

  test('move on uses the first started state and assigns the verified person; replay never sends or moves twice', async () => {
    const f = await taskFixture()
    const { input } = await draftFor(f)
    const first = await confirmLinearTask(f.owner, input, f)
    const again = await confirmLinearTask(f.owner, input, f)

    expect(first).toEqual(again)
    expect(first).toMatchObject({ kind: 'started', linear: 'updated' })
    expect(f.inputs).toEqual([
      { id: f.issue.id, input: { stateId: f.states[1]!.id, assigneeId: f.viewerId } },
    ])
    const task = await getConversation(first.sessionId, f.owner.userId, f.owner.teamId)

    expect(task).toMatchObject({
      generalAccess: 'none',
      parentSessionId: f.botId,
      mexericaProjectId: f.projectId,
      linkedResources: [
        {
          key: `linear/${f.orgId}/${f.issue.id}`,
          resourceId: f.issue.id,
          title: f.issue.identifier,
          url: 'https://linear.app/sample/issue/TST-17',
        },
      ],
    })
    const queued = localQueues.get(pendingKey(f.owner.userId, first.sessionId))

    expect(queued).toHaveLength(1)
    expect(queued?.[0]?.renderedText).toBe('My edited request\n\nLinear: TST-17')
    expect(JSON.stringify(task)).not.toContain('Private issue')
    expect(await previewLinearTask(f.owner, f.source, f)).toEqual({
      kind: 'existing',
      sessionId: first.sessionId,
    })
  })

  test('off with a personal OAuth account never asks for workflow or writes the issue', async () => {
    const f = await taskFixture()
    const { input } = await draftFor(f, f.oauthAccountId)
    const result = await confirmLinearTask(f.owner, { ...input, moveIssue: false }, f)

    expect(result).toMatchObject({ kind: 'started', linear: 'off' })
    expect(f.inputs).toEqual([])
    expect(f.queries.map(({ name }) => name)).toEqual(['LinearTaskIssue', 'LinearTaskIssue'])
    expect(localQueues.get(pendingKey(f.owner.userId, result.sessionId))).toHaveLength(1)
  })

  test('never reassigns another Linear user, reopens a closed issue, or invents a missing state', async () => {
    const f = await taskFixture()
    const { input } = await draftFor(f)

    f.issue.assignee = { id: randomUUID() }
    const assignee = f.issue.assignee

    expect(await confirmLinearTask(f.owner, input, f)).toMatchObject({ linear: 'updated' })
    expect(f.inputs).toEqual([{ id: f.issue.id, input: { stateId: f.states[1]!.id } }])
    expect(f.issue.assignee).toBe(assignee)
    for (const scenario of ['closed', 'missing']) {
      const next = await taskFixture()
      const reviewed = await draftFor(next)

      if (scenario === 'closed') next.issue.state.type = 'completed'
      else next.states.length = 0
      expect(await confirmLinearTask(next.owner, reviewed.input, next)).toMatchObject({
        kind: 'started',
        linear: scenario === 'closed' ? 'unchanged' : 'unavailable',
      })
      expect(next.inputs).toEqual([])
    }
  })

  test('changing the selected account, its viewer or organization, or revoking issue access makes confirmation fail closed', async () => {
    for (const scenario of ['selected', 'viewer', 'organization', 'issue']) {
      const f = await taskFixture()
      const { input } = await draftFor(f)

      if (scenario === 'selected') input.accountId = f.oauthAccountId
      if (scenario === 'viewer') f.replaceViewer()
      if (scenario === 'organization') f.replaceOrganization()
      if (scenario === 'issue') f.hideIssue()
      await expect(confirmLinearTask(f.owner, input, f)).rejects.toBeInstanceOf(AppError)
      expect(await linearItemLinks().countDocuments({ teamId: f.owner.teamId })).toBe(0)
      expect(f.inputs).toEqual([])
    }
  })

  test('a Project revoked after preview or a Bot outside the allowed destination cannot receive the request', async () => {
    const f = await taskFixture()
    const { input } = await draftFor(f)

    await expect(
      confirmLinearTask(f.owner, { ...input, botId: f.foreignBotId }, f),
    ).rejects.toMatchObject({ code: 'linear_task_destination_unavailable' })
    await setAccountBot(f.owner, f.source.accountId, f.botId, [])
    await expect(confirmLinearTask(f.owner, input, f)).rejects.toMatchObject({
      code: 'linear_task_destination_unavailable',
    })
    await setAccountBot(f.owner, f.source.accountId, f.botId, ['read'])
    await projects().updateOne(
      { _id: f.projectId },
      { $set: { createdBy: f.peer.toHexString(), visibility: 'private' } },
    )
    await expect(confirmLinearTask(f.owner, input, f)).rejects.toMatchObject({
      code: 'linear_task_destination_unavailable',
    })
    expect(f.inputs).toEqual([])
    expect(await agentConversations().countDocuments({ teamId: f.owner.teamId })).toBe(2)
  })

  test('a simultaneous double click and ambiguous Linear failure leave one Task and never repeat the mutation', async () => {
    const f = await taskFixture()
    const { input } = await draftFor(f)
    const entered = Promise.withResolvers<boolean>()
    const answer = Promise.withResolvers<Response>()

    f.onMutation(() => {
      entered.resolve(true)

      return answer.promise
    })
    const first = confirmLinearTask(f.owner, input, f)

    await Promise.race([entered.promise, first])
    try {
      await expect(confirmLinearTask(f.owner, input, f)).rejects.toMatchObject({
        code: 'linear_task_busy',
      })
    } finally {
      answer.resolve(new Response(null, { status: 503 }))
    }
    const result = await first

    expect(result).toMatchObject({ kind: 'started', linear: 'uncertain' })
    expect(await confirmLinearTask(f.owner, input, f)).toEqual(result)
    expect(f.inputs).toHaveLength(1)
    expect(localQueues.get(pendingKey(f.owner.userId, result.sessionId))).toHaveLength(1)
    expect(
      await agentConversations().countDocuments({
        teamId: f.owner.teamId,
        parentSessionId: f.botId,
      }),
    ).toBe(1)
    const registry = LINEAR_TEAM_DATA.find((row) => row.collection === 'mexerica_linear_item_links')

    await registry?.eraseAccount?.(f.owner.userId)
    expect(await linearItemLinks().countDocuments({ teamId: f.owner.teamId })).toBe(0)
  })

  test('the linked Task reads only its issue on the active signed-in turn', async () => {
    const f = await taskFixture()
    const { input } = await draftFor(f)
    const { sessionId } = await confirmLinearTask(f.owner, { ...input, moveIssue: false }, f)

    await verifyTaskTool(f, sessionId)
  })

  test('existing links disclose only readable Tasks in this team, including legacy bindings', async () => {
    await verifyExistingTaskLinks(await taskFixture())
  })

  test('preview and confirmation require a known write-capable team role', async () => {
    const f = await taskFixture()
    const { input } = await draftFor(f)

    await verifyTaskRoles(f, routes(f), input)
  })

  test('preview hides and confirmation rejects Bots with restrictive or uncertain access', async () => {
    const f = await taskFixture()
    const { input } = await draftFor(f)

    await verifyTaskBotPermissions(f, input)
  })

  test('an archived linked Task cannot be restarted and its receipt is erased with the team', async () => {
    const f = await taskFixture()
    const { input } = await draftFor(f)

    await verifyArchivedTask(f, input)
  })
})
