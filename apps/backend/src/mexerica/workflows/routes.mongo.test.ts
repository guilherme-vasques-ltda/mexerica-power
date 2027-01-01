// Workflows (MEP-1389) project routes against MongoDB: the capability contract, permissions,
// visibility, team and project scoping, and removing a workflow with open runs.
import { afterAll, beforeAll, beforeEach, describe, expect, test } from 'bun:test'
import { Hono } from 'hono'
import { ObjectId } from 'mongodb'

import { config } from '@/config'
import { agentConversations } from '@/lib/agent/db/shared'
import { reminders } from '@/lib/agent/reminders'
import { closeDb, connectDb } from '@/lib/db'
import { errorHandler } from '@/lib/errors'
import { createProjectRoutes } from '@/mexerica/projects/routes'

import { removeAccess, seedProject, seedTeam } from './access-test-support'
import { MAX_RUNNING_PER_TEAM } from './policy'
import { reportAgentResult, startRun } from './service'
import { setupWorkflowIndexes, workflowRuns, workflows } from './store'
import { stageReminderKey } from './withdraw'

import type { WorkflowRun } from './store'
import type { WorkflowTemplate } from './templates'
import type { NuphosTeamRole } from '@/lib/identity/types'
import type { TeamAuthVariables } from '@/mexerica/projects/route-env'
import type { ProjectDoc } from '@/mexerica/projects/schema'
import type { ProjectDeps } from '@/mexerica/projects/service'
import type { ProjectStore } from '@/mexerica/projects/store'

const teamA = new ObjectId().toHexString()
const teamB = new ObjectId().toHexString()
const ANA = new ObjectId().toHexString()
const BIA = new ObjectId().toHexString()
const CAIO = new ObjectId().toHexString()
const NOW = new Date('2026-12-20T12:00:00.000Z')
const projectA = '11111111-1111-4111-8111-111111111111'
const projectB = '22222222-2222-4222-8222-222222222222'
const membersOnly = '33333333-3333-4333-8333-333333333333'
const sessionA = `wf-routes-${teamA}`
const destination = `${sessionA}-destination`

function memoryStore(): ProjectStore {
  const docs: ProjectDoc[] = []
  const clone = <T>(value: T): T => structuredClone(value)

  return {
    list: async (teamId) => docs.filter((doc) => doc.teamId === teamId).map(clone),
    get: async (teamId, id) =>
      clone(docs.find((doc) => doc.teamId === teamId && doc._id === id) ?? null),
    insert: async (doc) => {
      docs.push(clone(doc))

      return true
    },
    update: async (teamId, id, revision, changes, now) => {
      const doc = docs.find((row) => row.teamId === teamId && row._id === id)

      if (!doc || doc.revision !== revision) return null
      Object.assign(doc, changes, { updatedAt: now, revision: doc.revision + 1 })

      return clone(doc)
    },
    remove: async (teamId, id) => {
      const at = docs.findIndex((row) => row.teamId === teamId && row._id === id)

      if (at < 0) return false
      docs.splice(at, 1)

      return true
    },
  }
}

function project(over: Partial<ProjectDoc>): ProjectDoc {
  return {
    _id: projectA,
    teamId: teamA,
    name: 'Workflow project',
    folder: 'workflow-project',
    repos: [],
    instructions: '',
    visibility: 'team',
    memberIds: [],
    createdBy: ANA,
    revision: 1,
    createdAt: NOW,
    updatedAt: NOW,
    ...over,
  }
}

const stage = {
  key: 'work',
  title: 'Work',
  kind: 'agent_step',
  timeoutMinutes: 60,
  instructions: 'Do the work',
}

async function harness() {
  const store = memoryStore()
  let enabled = true
  let agent = false
  let signedIn = false
  const app = new Hono<{ Variables: TeamAuthVariables }>()
  let who: { teamId: string; userId: string; role: NuphosTeamRole } = {
    teamId: teamA,
    userId: ANA,
    role: 'EDITOR',
  }

  await store.insert(project({}))
  await store.insert(project({ _id: projectB, name: 'Other', folder: 'other' }))
  await store.insert(
    project({
      _id: membersOnly,
      name: 'Members',
      folder: 'members',
      visibility: 'members',
      memberIds: [ANA],
    }),
  )
  const deps: Partial<ProjectDeps> & {
    notes?: () => boolean
    area?: () => boolean
    management?: () => boolean
    deliverables?: () => boolean
    workflows?: () => boolean
    move?: () => Promise<void>
  } = {
    store,
    memberIds: async () => [ANA, BIA, CAIO],
    now: () => NOW,
    notes: () => false,
    area: () => false,
    management: () => false,
    deliverables: () => false,
    workflows: () => enabled,
    removeNotes: async () => {},
    move: async () => {},
  }

  app.onError(errorHandler)
  app.use('*', async (c, next) => {
    c.set('teamId', who.teamId)
    c.set('userId', who.userId)
    c.set('teamRole', who.role)
    if (signedIn) c.set('sessionId', 'signed-in')
    if (agent) c.set('agentRun' as never, true as never)
    await next()
  })
  app.route('/', createProjectRoutes(deps))
  const call = (method: string, path: string, body?: unknown, headers?: Record<string, string>) =>
    app.request(path, {
      method,
      ...(body === undefined ? {} : { body: JSON.stringify(body) }),
      headers: {
        ...(body === undefined ? {} : { 'content-type': 'application/json' }),
        ...headers,
      },
    })

  return {
    call,
    as: (userId: string, role: NuphosTeamRole = 'EDITOR', teamId = teamA) => {
      who = { teamId, userId, role }
    },
    asAgent: (value: boolean) => {
      agent = value
    },
    asSignedIn: (value: boolean) => {
      signedIn = value
    },
    setEnabled: (value: boolean) => {
      enabled = value
    },
  }
}

const createBody = (over: Record<string, unknown> = {}) => ({
  name: 'Ship it',
  sessionId: sessionA,
  stages: [stage],
  ...over,
})

describe.skipIf(!process.env.TEST_MONGODB_URI)('workflow routes', () => {
  beforeAll(async () => {
    await connectDb()
    await setupWorkflowIndexes()
    await seedTeam(teamA, [ANA, BIA, CAIO])
    await seedProject(teamA, projectA, ANA)
  })
  beforeEach(async () => {
    await workflows().deleteMany({ teamId: { $in: [teamA, teamB] } })
    await workflowRuns().deleteMany({ teamId: { $in: [teamA, teamB] } })
    await agentConversations().deleteMany({ sessionId: { $in: [sessionA, destination] } })
    await agentConversations().insertOne({
      sessionId: sessionA,
      teamId: teamA,
      userId: ANA,
      mexericaProjectId: projectA,
      title: 'workflow',
      firstMessage: 'hi',
      messageCount: 0,
      createdAt: NOW,
      lastActiveAt: NOW,
    })
  })
  afterAll(async () => {
    await reminders().deleteMany({ teamId: teamA, sessionId: sessionA })
    await workflows().deleteMany({ teamId: { $in: [teamA, teamB] } })
    await workflowRuns().deleteMany({ teamId: { $in: [teamA, teamB] } })
    await removeAccess(teamA)
    await agentConversations().deleteMany({ sessionId: { $in: [sessionA, destination] } })
    await closeDb()
  })

  test('contract both ways: capability and routes follow the server flag', async () => {
    const { call, setEnabled } = await harness()

    setEnabled(false)
    expect(await (await call('GET', '/capabilities')).json()).not.toHaveProperty('projectWorkflows')
    expect((await call('GET', `/${projectA}/workflows`)).status).toBe(404)
    expect((await call('GET', `/${projectA}/workflows/workflow-templates`)).status).toBe(404)
    setEnabled(true)
    expect(await (await call('GET', '/capabilities')).json()).toHaveProperty('projectWorkflows', 1)
    const list = await call('GET', `/${projectA}/workflows`)

    expect(list.status).toBe(200)
    expect(await list.json()).toEqual({ workflows: [], runs: [], library: 1, canEdit: true })
  })

  test('advertises the confirmation template and capability only when enabled', async () => {
    const { call } = await harness()
    const path = `/${projectA}/workflows/workflow-templates`
    const previous = config.mexericaWorkflowConfirmations
    const baseTemplates = [
      'triage-fix-approve-pr',
      'incident-triage',
      'review-and-publish',
      ...(config.mexericaWorkflowRepairs ? ['stopped-automation'] : []),
    ]
    const templatesAt = async (enabled: boolean) => {
      config.mexericaWorkflowConfirmations = enabled
      const response = await call('GET', path)

      expect(response.status).toBe(200)

      return (await response.json()) as {
        confirmationWait?: boolean
        templates: WorkflowTemplate[]
      }
    }

    try {
      const active = await templatesAt(true)

      expect(active).toHaveProperty('confirmationWait', true)
      expect(active.templates.map(({ id }) => id)).toEqual([...baseTemplates, 'confirmation-wait'])
      expect(active.templates.find(({ id }) => id === 'confirmation-wait')?.stages).toEqual([
        {
          key: 'confirmation',
          kind: 'confirmation_wait',
          title: 'Wait for a confirmation',
          timeoutMinutes: 60,
        },
        {
          key: 'announce',
          kind: 'notify',
          title: 'Announce the confirmation',
          timeoutMinutes: 5,
        },
      ])
      for (const template of active.templates)
        for (const step of template.stages) {
          expect(typeof step.key).toBe('string')
          expect(typeof step.kind).toBe('string')
        }

      const inactive = await templatesAt(false)

      expect(inactive).not.toHaveProperty('confirmationWait')
      expect(inactive.templates.map(({ id }) => id)).toEqual(baseTemplates)
    } finally {
      config.mexericaWorkflowConfirmations = previous
    }
  })

  test('reuses a version with new inputs and protects existing runs when a draft changes', async () => {
    const { call, as } = await harness()
    const base = `/${projectA}/workflows`
    const created = await call('POST', base, createBody({ enabled: false }))

    expect(created.status).toBe(201)
    const draft = (await created.json()) as { id: string; revision: number; enabled: boolean }
    const path = `${base}/${draft.id}`

    expect(draft.enabled).toBe(false)
    expect((await call('POST', `${path}/runs`, { input: 'October' })).status).toBe(409)
    expect(await workflowRuns().countDocuments({ teamId: teamA })).toBe(0)

    const enabled = await call('PATCH', path, { enabled: true })
    const active = (await enabled.json()) as { revision: number }
    const inputs = ['October', 'November']

    for (const input of inputs) {
      expect((await call('POST', `${path}/runs`, { input })).status).toBe(201)
    }

    const edit = {
      revision: active.revision,
      name: 'Updated',
      stages: [{ ...stage, title: 'Check totals' }],
    }

    as(BIA, 'ADMINISTRATOR')
    expect((await call('PATCH', path, edit)).status).toBe(403)
    as(ANA)
    const changed = await call('PATCH', path, edit)

    expect(changed.status).toBe(200)
    expect(await changed.json()).toMatchObject({ enabled: false, revision: active.revision + 1 })
    expect((await call('PATCH', path, edit)).status).toBe(409)
    for (const patch of [{ enabled: true }, { enabled: true, expectedRevision: active.revision }]) {
      expect((await call('PATCH', path, patch)).status).toBe(409)
      expect((await call('POST', `${path}/runs`, {})).status).toBe(409)
    }
    expect(
      (await call('PATCH', path, { enabled: true, expectedRevision: active.revision + 1 })).status,
    ).toBe(200)
    for (const stale of [{}, { expectedRevision: active.revision }]) {
      expect((await call('POST', `${path}/runs`, stale)).status).toBe(409)
    }
    expect((await call('POST', `${path}/runs`, { expectedRevision: 0 })).status).toBe(400)
    const runs = await workflowRuns().find({ teamId: teamA }).toArray()

    expect(
      runs.map(({ input }) => input).toSorted((a, b) => (a ?? '').localeCompare(b ?? '')),
    ).toEqual(['November', 'October'])
    expect(runs.every((run) => run.workflowRevision === active.revision)).toBe(true)
    expect(runs.every((run) => run.definitionSnapshot.stages[0]?.title === stage.title)).toBe(true)
    const expectedRevision = active.revision + 2
    const fresh = await call('POST', `${path}/runs`, { expectedRevision, input: 'December' })

    expect(fresh.status).toBe(201)
    expect(await workflowRuns().findOne({ teamId: teamA, input: 'December' })).toMatchObject({
      workflowRevision: expectedRevision,
      definitionSnapshot: { stages: [{ title: 'Check totals' }] },
    })
  })

  test('a viewer cannot create, start or decide; an editor can', async () => {
    const { call, as } = await harness()
    const created = await call('POST', `/${projectA}/workflows`, createBody())

    expect(created.status).toBe(201)
    const workflow = (await created.json()) as { id: string }
    const started = await call('POST', `/${projectA}/workflows/${workflow.id}/runs`, {})

    expect(started.status).toBe(201)
    const run = (await started.json()) as { id: string }

    as(CAIO, 'VIEWER')
    expect((await call('POST', `/${projectA}/workflows`, createBody())).status).toBe(403)
    expect((await call('POST', `/${projectA}/workflows/${workflow.id}/runs`, {})).status).toBe(403)
    expect(
      (await call('POST', `/${projectA}/workflows/runs/${run.id}/decide`, { decision: 'cancel' }))
        .status,
    ).toBe(403)
    expect(
      (await call('PATCH', `/${projectA}/workflows/${workflow.id}`, { enabled: false })).status,
    ).toBe(403)
    expect((await call('DELETE', `/${projectA}/workflows/${workflow.id}`)).status).toBe(403)
  })

  test('a non-member of a members-only project and another team get 404', async () => {
    const { call, as } = await harness()

    as(BIA, 'EDITOR')
    expect((await call('GET', `/${membersOnly}/workflows`)).status).toBe(404)
    expect((await call('POST', `/${membersOnly}/workflows`, createBody())).status).toBe(404)
    as(ANA, 'EDITOR', teamB)
    expect((await call('GET', `/${projectA}/workflows`)).status).toBe(404)
    expect((await call('POST', `/${projectA}/workflows`, createBody())).status).toBe(404)
  })

  test('a run id from another project in the same team answers 404', async () => {
    const { call, as } = await harness()
    const created = (await (await call('POST', `/${projectA}/workflows`, createBody())).json()) as {
      id: string
    }
    const run = (await (
      await call('POST', `/${projectA}/workflows/${created.id}/runs`, {})
    ).json()) as { id: string }

    as(ANA, 'EDITOR')
    expect(
      (
        await call('POST', `/${projectB}/workflows/runs/${run.id}/decide`, {
          decision: 'cancel',
        })
      ).status,
    ).toBe(404)
    expect((await call('POST', `/${projectB}/workflows/runs/${run.id}/pause`)).status).toBe(404)
  })

  test('starting a run past 20 open runs answers 409 too_many_runs', async () => {
    const { call } = await harness()
    const created = (await (await call('POST', `/${projectA}/workflows`, createBody())).json()) as {
      id: string
    }

    for (let index = 0; index < 20; index += 1)
      await startRun(
        { teamId: teamA, projectId: projectA, workflowId: created.id, startedBy: ANA },
        NOW,
      )
    const res = await call('POST', `/${projectA}/workflows/${created.id}/runs`, {})

    expect(res.status).toBe(409)
    expect(await res.json()).toMatchObject({ error: { code: 'too_many_runs' } })
  })

  test('the project sees a reason only while the run is queued and capacity is full', async () => {
    const { call, as } = await harness()
    const created = await call(
      'POST',
      `/${projectA}/workflows`,
      createBody({ maxConcurrentRuns: 1 }),
    )
    const workflowId = ((await created.json()) as { id: string }).id
    const run = await startRun(
      { teamId: teamA, projectId: projectA, workflowId, startedBy: ANA },
      NOW,
    )
    const id = run._id.toHexString()
    const { openSlot: _, ...base } = run
    const occupied = (over: Partial<WorkflowRun>): WorkflowRun => ({
      ...base,
      _id: new ObjectId(),
      status: 'running',
      ...over,
    })
    const read = async () => {
      const reply = await call('GET', `/${projectA}/workflows`)
      const data = (await reply.json()) as {
        runs: { id: string; status: string; queueWait?: string }[]
      }

      return data.runs.find((row) => row.id === id)
    }
    const otherWorkflow = new ObjectId()

    await workflowRuns().insertMany(
      Array.from({ length: MAX_RUNNING_PER_TEAM }, () => occupied({ teamId: teamB })),
    )
    const approval = occupied({ status: 'waiting_approval' })
    const repair = occupied({
      repair: {
        automationId: 'other-work',
        ownerUserId: ANA,
        steps: [
          { stageKey: 'work', action: 'automation_resume', phase: 'watching', preview: null },
        ],
      },
    })

    await workflowRuns().insertMany([approval, repair])
    expect((await read())?.queueWait).toBeUndefined()

    const sameWorkflow = occupied({})

    await workflowRuns().insertOne(sameWorkflow)
    expect((await read())?.queueWait).toBe('workflow_capacity')

    await workflowRuns().insertMany(
      Array.from({ length: MAX_RUNNING_PER_TEAM - 1 }, () =>
        occupied({ workflowId: otherWorkflow, projectId: projectB }),
      ),
    )
    expect((await read())?.queueWait).toBe('team_capacity')
    await workflowRuns().deleteOne({ _id: sameWorkflow._id })
    await workflowRuns().insertOne(occupied({ workflowId: otherWorkflow, projectId: projectB }))
    expect((await read())?.queueWait).toBe('team_capacity')
    expect(await workflowRuns().findOne({ _id: run._id })).toMatchObject({
      status: 'queued',
      version: run.version,
    })

    await workflowRuns().updateOne({ _id: run._id }, { $set: { status: 'running', attempt: 1 } })
    expect(await read()).toMatchObject({ status: 'running' })
    expect((await read())?.queueWait).toBeUndefined()
    await workflowRuns().updateOne(
      { _id: run._id },
      { $set: { status: 'cancelled', endedAt: NOW } },
    )
    expect((await read())?.queueWait).toBeUndefined()
    as(ANA, 'EDITOR', teamB)
    expect((await call('GET', `/${projectA}/workflows`)).status).toBe(404)
  })

  test('contract: a run says when its cancelled stage may still finish, until its deadline', async () => {
    const h = await harness()
    const created = await h.call('POST', `/${projectA}/workflows`, {
      name: 'Draining',
      sessionId: sessionA,
      stages: [stage],
    })
    const workflowId = ((await created.json()) as { id: string }).id
    const run = await startRun(
      { teamId: teamA, projectId: projectA, workflowId, startedBy: ANA },
      NOW,
    )
    const id = run._id.toHexString()
    const cancelledStageOf = async () => {
      const list = (await (await h.call('GET', `/${projectA}/workflows`)).json()) as {
        runs: { id: string; cancelledStage: string | null }[]
      }

      return list.runs.find((row) => row.id === id)?.cancelledStage
    }

    await workflowRuns().updateOne(
      { _id: run._id },
      { $set: { status: 'running', pendingEffectKey: run.idempotencyKey } },
    )
    expect(await cancelledStageOf()).toBeNull()
    h.as(CAIO, 'VIEWER')
    expect((await h.call('POST', `/${projectA}/workflows/runs/${id}/cancel`)).status).toBe(403)
    h.as(ANA)
    const cancelled = await h.call('POST', `/${projectA}/workflows/runs/${id}/cancel`)

    expect(await cancelled.json()).toMatchObject({
      status: 'cancelled',
      cancelledStage: 'may_finish',
    })
    expect(await cancelledStageOf()).toBe('may_finish')
    await workflowRuns().updateOne({ _id: run._id }, { $set: { 'cancelledStage.until': NOW } })
    expect(await cancelledStageOf()).toBe('no_answer')
  })

  test('contract: a failed step tells who may choose, and takes one choice for the version seen', async () => {
    const h = await harness()
    const created = await h.call('POST', `/${projectA}/workflows`, createBody())
    const workflowId = ((await created.json()) as { id: string }).id
    const started = await startRun(
      { teamId: teamA, projectId: projectA, workflowId, startedBy: ANA },
      NOW,
    )
    const id = started._id.toHexString()

    await workflowRuns().updateOne(
      { _id: started._id },
      { $set: { status: 'running', pendingEffectKey: started.idempotencyKey } },
    )
    await reportAgentResult(
      teamA,
      id,
      started.idempotencyKey,
      'fail',
      'No access',
      1,
      undefined,
      NOW,
    )
    const listed = async () => {
      const list = (await (await h.call('GET', `/${projectA}/workflows`)).json()) as {
        runs: {
          status: string
          reason: string
          failure: Record<string, unknown> & { version: number }
        }[]
      }

      return list.runs[0]!
    }
    const recover = (body: unknown) =>
      h.call('POST', `/${projectA}/workflows/runs/${id}/recover`, body)
    const preview = (body: unknown, projectId = projectA) =>
      h.call('POST', `/${projectId}/workflows/runs/${id}/handoff-preview`, body)
    const run = await listed()
    const { version } = run.failure
    const handoff = { version, sessionId: destination, guidance: 'Do not publish' }
    const source = (await agentConversations().findOne({ sessionId: sessionA }))!

    await agentConversations().insertOne({
      ...source,
      _id: new ObjectId(),
      sessionId: handoff.sessionId,
    })

    expect(run).toMatchObject({
      status: 'paused',
      reason: 'stage_failed',
      setAside: [],
      failure: {
        stageKey: 'work',
        cause: 'reported',
        said: 'No access',
        choices: ['retry', 'handoff', 'skip', 'confirm', 'cancel'],
        canGuide: true,
        canPreviewHandoff: true,
        repeatRequired: true,
      },
    })
    h.as(CAIO, 'VIEWER')
    expect((await listed()).failure).toMatchObject({ choices: [], canGuide: false })
    expect((await recover({ choice: 'skip', version })).status).toBe(403)
    expect((await listed()).failure).not.toHaveProperty('canPreviewHandoff')
    expect((await preview(handoff)).status).toBe(403)
    // Who may run the workflow but not write to the Bot chooses, and gives it no instruction.
    h.as(BIA, 'EDITOR')
    expect((await listed()).failure).toMatchObject({
      choices: ['retry', 'handoff', 'skip', 'confirm', 'cancel'],
      canGuide: false,
    })
    const guided = { choice: 'retry', version, guidance: 'Open the other conversation' }
    const refused = await recover(guided)

    expect(refused.status).toBe(403)
    expect(await refused.json()).toMatchObject({ error: { code: 'conversation_read_only' } })
    expect((await preview(handoff)).status).toBe(400)
    expect((await listed()).failure.version).toBe(version)
    await agentConversations().updateOne(
      { sessionId: sessionA },
      { $set: { participantIds: [BIA] } },
    )
    expect((await listed()).failure).toMatchObject({ canGuide: true })
    h.as(ANA)
    expect((await preview(handoff, projectB)).status).toBe(404)
    expect((await preview({ ...handoff, version: version - 1 })).status).toBe(409)
    const reviewed = await preview(handoff)

    expect(reviewed.headers.get('Cache-Control')).toBe('private, no-store')
    expect(await reviewed.json()).toEqual({
      input: { state: 'absent' },
      previousOutput: { state: 'absent' },
      guidance: 'Do not publish',
    })
    for (const [path, body] of [
      ['recover', { choice: 'retry', version }],
      ['recover', { choice: 'handoff', ...handoff }],
      ['resume', undefined],
    ] as const) {
      const unchecked = await h.call('POST', `/${projectA}/workflows/runs/${id}/${path}`, body)

      expect(unchecked.status).toBe(409)
      expect(await unchecked.json()).toMatchObject({
        error: { code: 'workflow_repeat_check_required' },
      })
    }
    expect((await listed()).failure.version).toBe(version)
    await agentConversations().deleteOne({ sessionId: handoff.sessionId })
    expect((await recover({ choice: 'skip' })).status).toBe(400)
    expect((await recover({ choice: 'skip', version, guidance: 'x' })).status).toBe(400)
    expect((await recover({ choice: 'handoff', version })).status).toBe(400)
    expect((await recover({ choice: 'retry', version, sessionId: sessionA })).status).toBe(400)
    expect((await recover({ choice: 'handoff', version, sessionId: 'nope' })).status).toBe(400)
    expect((await recover({ choice: 'retry', version, guidance: 'x'.repeat(501) })).status).toBe(
      400,
    )
    const stale = await recover({ choice: 'retry', version: version - 1 })

    expect(stale.status).toBe(409)
    expect(await stale.json()).toMatchObject({ error: { code: 'conflict' } })
    h.asAgent(true)
    expect((await preview(handoff)).status).toBe(403)
    for (const path of ['recover', 'resume']) {
      const byBot = await h.call('POST', `/${projectA}/workflows/runs/${id}/${path}`, {
        choice: 'skip',
        version,
      })

      expect(byBot.status).toBe(403)
      expect(await byBot.json()).toMatchObject({ error: { code: 'project_people_only' } })
    }
    h.asAgent(false)
    const done = await recover({ choice: 'confirm', version })

    expect(await done.json()).toMatchObject({
      status: 'completed',
      failure: null,
      setAside: [{ stageKey: 'work', choice: 'confirm' }],
    })
    expect((await recover({ choice: 'confirm', version })).status).toBe(409)
  })

  test.each(
    ['0.183.0', '0.185.0', '0.186.0'].flatMap((version) =>
      (['retry', 'handoff', 'resume'] as const).map((action) => [version, action] as const),
    ),
  )('legacy Desktop %s keeps %s on its original path', async (version, action) => {
    const h = await harness()
    const headers = { 'x-atlas-client': `nuphos-desktop/${version}` }

    h.asSignedIn(true)
    const created = await h.call('POST', `/${projectA}/workflows`, createBody())
    const { id: workflowId } = (await created.json()) as { id: string }
    const started = await startRun(
      { teamId: teamA, projectId: projectA, workflowId, startedBy: ANA },
      NOW,
    )
    const id = started._id.toHexString()
    const runPath = `/${projectA}/workflows/runs/${id}`
    const send = (suffix: string, body?: unknown) =>
      h.call('POST', `${runPath}/${suffix}`, body, headers)
    const source = (await agentConversations().findOne({ sessionId: sessionA }))!

    await agentConversations().insertOne({ ...source, _id: new ObjectId(), sessionId: destination })
    await workflowRuns().updateOne(
      { _id: started._id },
      { $set: { status: 'running', pendingEffectKey: started.idempotencyKey } },
    )
    if (action === 'resume') {
      await reminders().insertOne({
        _id: new ObjectId(),
        teamId: teamA,
        userId: ANA,
        sessionId: sessionA,
        kind: 'alarm',
        status: 'delivered',
        attempts: 1,
        dedupeKey: stageReminderKey(started.idempotencyKey),
        text: 'Original wake',
        timeZone: 'UTC',
        dueAt: NOW,
        nextAttemptAt: NOW,
        createdAt: NOW,
      })
      expect((await send('pause')).status).toBe(200)
    } else {
      await reportAgentResult(
        teamA,
        id,
        started.idempotencyKey,
        'fail',
        'Private failure',
        1,
        undefined,
        NOW,
      )
    }
    const before = (await workflowRuns().findOne({ _id: started._id }))!
    const response = await h.call('GET', `/${projectA}/workflows`, undefined, headers)
    const { runs } = (await response.json()) as {
      runs: { failure: { choices: string[]; repeatRequired?: true; version: number } | null }[]
    }
    const { failure } = runs[0]!

    if (action === 'resume') {
      expect(failure).toBeNull()
      for (const choice of ['retry', 'handoff'] as const) {
        const premature = await send('recover', {
          choice,
          version: before.version,
          ...(choice === 'handoff' ? { sessionId: destination } : {}),
        })

        expect(premature.status).toBe(409)
        expect(await premature.json()).toMatchObject({ error: { code: 'illegal_transition' } })
      }
    } else {
      expect(failure).toMatchObject({ choices: ['retry', 'handoff', 'skip', 'confirm', 'cancel'] })
      expect(failure).not.toHaveProperty('repeatRequired')
    }

    const body =
      action === 'resume'
        ? undefined
        : {
            choice: action,
            version: before.version,
            ...(action === 'handoff' ? { sessionId: destination } : {}),
          }
    const suffix = action === 'resume' ? 'resume' : 'recover'

    expect((await send(suffix, body)).status).toBe(200)
    const after = (await workflowRuns().findOne({ _id: started._id }))!

    expect(after).toMatchObject({ status: 'queued', stageIndex: 0, attempt: 0, round: 1 })
    expect(after.idempotencyKey).not.toBe(before.idempotencyKey)
    expect(after.stepBots?.[0]?.sessionId).toBe(action === 'handoff' ? destination : undefined)
    expect(after.failureExcerpt).toBeUndefined()
    expect((await send(suffix, body)).status).toBe(409)
    expect(await workflowRuns().findOne({ _id: started._id })).toEqual(after)
  })

  test('removing a workflow is refused while it has an open run, then works', async () => {
    const { call } = await harness()
    const created = (await (await call('POST', `/${projectA}/workflows`, createBody())).json()) as {
      id: string
    }
    const run = (await (
      await call('POST', `/${projectA}/workflows/${created.id}/runs`, {})
    ).json()) as { id: string }

    expect((await call('DELETE', `/${projectA}/workflows/${created.id}`)).status).toBe(409)
    const cancelled = await call('POST', `/${projectA}/workflows/runs/${run.id}/cancel`)

    expect(cancelled.status).toBe(200)
    expect(await cancelled.json()).toMatchObject({ status: 'cancelled' })
    expect((await call('DELETE', `/${projectA}/workflows/${created.id}`)).status).toBe(204)
  })

  test('presenters strip gate headers and keep every gate readable', async () => {
    const previous = config.mexericaScheduledGate.httpGatesEnabled

    config.mexericaScheduledGate.httpGatesEnabled = true
    try {
      const { call } = await harness()
      const created = (await (
        await call(
          'POST',
          `/${projectA}/workflows`,
          createBody({
            stages: [
              {
                key: 'check',
                title: 'Check',
                kind: 'gate_check',
                timeoutMinutes: 5,
                gate: { kind: 'http', url: 'https://example.com/check', method: 'GET' },
              },
            ],
          }),
        )
      ).json()) as { id: string }

      await workflows().updateOne(
        { _id: new ObjectId(created.id) },
        { $set: { 'stages.0.gate.headers': { Authorization: 'Bearer secret-token' } } },
      )
      const listed = (await (await call('GET', `/${projectA}/workflows`)).json()) as {
        workflows: { stages: { gate?: Record<string, unknown> }[] }[]
      }
      const gate = listed.workflows[0]!.stages[0]!.gate!

      expect(gate.kind).toBe('http')
      expect(gate.url).toBe('https://example.com/check')
      expect(gate).not.toHaveProperty('headers')
      expect(JSON.stringify(listed)).not.toContain('secret-token')
    } finally {
      config.mexericaScheduledGate.httpGatesEnabled = previous
    }
  })

  test('enabling and disabling a workflow is reflected in the list and on start', async () => {
    const { call } = await harness()
    const created = (await (await call('POST', `/${projectA}/workflows`, createBody())).json()) as {
      id: string
    }
    const patched = await call('PATCH', `/${projectA}/workflows/${created.id}`, { enabled: false })

    expect(patched.status).toBe(200)
    expect(await patched.json()).toMatchObject({ enabled: false })
    expect((await call('POST', `/${projectA}/workflows/${created.id}/runs`, {})).status).toBe(409)
    const listed = (await (await call('GET', `/${projectA}/workflows`)).json()) as {
      workflows: { enabled: boolean }[]
    }

    expect(listed.workflows[0]?.enabled).toBe(false)
  })
})
