import { readFileSync } from 'node:fs'
import { randomUUID } from 'node:crypto'

import { afterAll, beforeAll, describe, expect, setSystemTime, spyOn, test } from 'bun:test'
import { strFromU8, unzipSync } from 'fflate'
import { ObjectId } from 'mongodb'

import { config } from '@/config'
import { app } from '@/index-app'
import { agentConversations } from '@/lib/agent/db/shared'
import { closeDb, connectDb, db } from '@/lib/db'
import { authenticateSession, signNuphosToken } from '@/lib/identity/auth'
import { createUserSession, userSessions } from '@/lib/identity/sessions'
import { teams, users } from '@/lib/identity/shared'
import { deleteTeam, leaveTeam, removeUserFromTeam } from '@/lib/identity/team-removal'
import { updateTeamMemberRole } from '@/lib/identity/team-roles'
import { addUserToTeam } from '@/lib/identity/teams'
import { exportTeam } from '@/lib/team-migration/export'
import { projects } from '@/mexerica/projects/store'
import { waitingWorkflowRuns } from '@/mexerica/berga/workflow-attention'
import { sweepWorkflows } from '@/mexerica/workflows/sweeper'
import { workflowRuns, workflows } from '@/mexerica/workflows/store'
import { mayDeliverReviewedAnswer } from '@/mexerica/workflows/person-question-access'
import { stagePrompt } from '@/mexerica/workflows/stage-prompt'
import { eraseDueMexericaData, TEAM_RETENTION_MS } from '@/mexerica/team-data/erasure'
import { metricsRegistry } from '@/otel/metrics'

import { sharedTasks } from './collection'
import { SHARED_TASK_DATA } from './erasure'
import { changeSharedTask, createSharedTask, seeSharedTask } from './store'

import type { taskDetail } from './reads'
import type { NuphosTeamRole } from '@/lib/identity'

const savedDatabase = config.mongoDb
const savedFlags = { ...config.mexericaSharedTasks }
const savedWorkflows = config.mexericaWorkflows
const selectPair = (teamId: string, one: string, two: string) =>
  config.mexericaSharedTasks.pairs.set(teamId, [one, two])

async function person(name: string) {
  const userId = new ObjectId()
  const id = userId.toHexString()

  await users().insertOne({
    _id: userId,
    name,
    email: `${id}@example.invalid`,
    username: id,
    language: 'en',
    avatarURL: '',
    createdAt: new Date(),
    updatedAt: new Date(),
  })

  return { id, userId, token: await createUserSession(id) }
}

async function team(
  owner: Awaited<ReturnType<typeof person>>,
  members: { userId: ObjectId; role: NuphosTeamRole }[],
) {
  const _id = new ObjectId()
  const joinedAt = new Date('2025-01-01T00:00:00Z')

  await teams().insertOne({
    _id,
    name: 'Equipe fictícia',
    ownerID: owner.userId,
    members: [{ userId: owner.userId, role: 'ADMINISTRATOR' }, ...members].map(
      ({ userId, role }) => ({ userId, role: role as NuphosTeamRole, joinedAt }),
    ),
    avatarUrl: '',
    contactEmails: [],
    createdAt: joinedAt,
    updatedAt: joinedAt,
  })

  return { oid: _id, id: _id.toHexString(), joinedAt: joinedAt.toISOString() }
}

function invoke(teamId: string, token: string, path = '', body?: object) {
  return app.request(`/teams/${teamId}/mexerica-shared-tasks${path}`, {
    method: body ? 'POST' : 'GET',
    headers: {
      authorization: `Bearer ${token}`,
      ...(body ? { 'content-type': 'application/json' } : {}),
    },
    ...(body ? { body: JSON.stringify(body) } : {}),
  })
}

const input = (assigneeId: string, joinedAt: string) => ({
  assigneeId,
  joinedAt,
  title: 'Conferir orçamento fictício',
  description: 'Somente ensaio',
  key: crypto.randomUUID(),
})

function command(action: string, revision: number) {
  return { action, revision, key: crypto.randomUUID() }
}

async function assignment(teamId: string, token: string, body: ReturnType<typeof input>) {
  const response = await invoke(teamId, token, '', body)

  expect(response.status).toBe(200)

  return response.json() as Promise<{
    receipt: { id: string; revision: number }
    task: { id: string; status: string }
  }>
}

describe.skipIf(!process.env.TEST_MONGODB_URI)('human shared tasks against a replica set', () => {
  beforeAll(async () => {
    config.mongoDb = `mep_881_${new ObjectId().toHexString()}`
    await connectDb()
    Object.assign(config.mexericaSharedTasks, { read: true, write: true, pairs: new Map() })
  })

  afterAll(async () => {
    await db().dropDatabase()
    await closeDb()
    config.mongoDb = savedDatabase
    config.mexericaWorkflows = savedWorkflows
    Object.assign(config.mexericaSharedTasks, savedFlags)
  })

  test('a private workflow question accepts one validated answer and the requester continues once', async () => {
    const [ana, bia, third] = await Promise.all([person('Ana'), person('Bia'), person('Caio')])
    const one = await team(ana, [
      { userId: bia.userId, role: 'EDITOR' },
      { userId: third.userId, role: 'EDITOR' },
    ])
    const projectId = randomUUID()
    const now = new Date()
    const workflowId = new ObjectId()
    const definitionSnapshot = {
      createdBy: ana.id,
      sessionId: 'private-agent-conversation',
      maxAttemptsPerStage: 3,
      stages: [
        {
          key: 'collect-answer',
          kind: 'human_approval',
          title: 'Private stage',
          prompt: 'Private approval',
          timeoutMinutes: 10,
        },
        {
          key: 'draft-plan',
          kind: 'agent_step',
          title: 'Use the value',
          instructions: 'Prepare a plan with the answer.',
          timeoutMinutes: 10,
        },
      ] as const,
    }
    const stages = [...definitionSnapshot.stages]
    const teamId = one.id

    await projects().insertOne({
      _id: projectId,
      teamId,
      name: 'Private project',
      folder: 'private-project',
      visibility: 'private',
      memberIds: [],
      createdBy: ana.id,
      repos: [],
      instructions: '',
      revision: 1,
      createdAt: now,
      updatedAt: now,
    })
    await workflows().insertOne({
      ...definitionSnapshot,
      stages,
      teamId,
      projectId,
      _id: workflowId,
      name: 'Private workflow',
      maxConcurrentRuns: 1,
      enabled: true,
      revision: 1,
      createdAt: now,
      updatedAt: now,
    })
    const seedRun = async () => {
      const _id = new ObjectId()

      await workflowRuns().insertOne({
        _id,
        teamId,
        projectId,
        workflowId,
        workflowRevision: 1,
        definitionSnapshot: { ...definitionSnapshot, stages },
        status: 'waiting_approval',
        stageIndex: 0,
        version: 1,
        attempt: 0,
        history: [],
        completedEffects: [],
        tokens: 0,
        startedBy: ana.id,
        queuedAt: now,
        createdAt: now,
        updatedAt: now,
        stageStartedAt: now,
        stageDeadlineAt: new Date('2024-01-01T00:00:00Z'),
        idempotencyKey: `${_id.toHexString()}:collect-answer:0`,
        input: 'Private input',
      })

      return _id
    }
    const route = `/teams/${teamId}/mexerica-projects/${projectId}/workflows`
    const workflowsCall = (token: string, suffix = '', value?: object) =>
      app.request(route + suffix, {
        method: value ? 'POST' : 'GET',
        headers: {
          authorization: `Bearer ${token}`,
          ...(value ? { 'content-type': 'application/json' } : {}),
        },
        ...(value ? { body: JSON.stringify(value) } : {}),
      })
    const question = {
      action: 'ask',
      version: 1,
      assigneeId: bia.id,
      joinedAt: one.joinedAt,
      question: 'What budget was released?',
      field: { kind: 'number', unit: 'BRL' },
    }
    const commandFor = (run: ObjectId, action: string) => `/runs/${run.toHexString()}/${action}`
    const list = async (token: string) =>
      (await invoke(teamId, token)).json() as Promise<{
        items: Awaited<ReturnType<typeof taskDetail>>[]
      }>
    const runId = await seedRun()
    const runQuestion = commandFor(runId, 'person-question')

    config.mexericaWorkflows = true
    selectPair(teamId, ana.id, bia.id)
    expect((await workflowsCall(ana.token, runQuestion, question)).status).toBe(404)
    config.mexericaSharedTasks.questionPilotTeam = teamId
    try {
      const templates = (await (await workflowsCall(ana.token, '/workflow-templates')).json()) as {
        templates: { id: string; stages: typeof stages }[]
      }
      const template = templates.templates.find(({ id }) => id === 'person-question-pilot')

      expect(template?.stages.map(({ kind }) => kind)).toEqual(['human_approval', 'agent_step'])
      const roomFilter = { sessionId: definitionSnapshot.sessionId, teamId }

      expect((await workflowsCall(ana.token, runQuestion, question)).status).toBe(409)
      await agentConversations().insertOne({
        sessionId: definitionSnapshot.sessionId,
        teamId,
        userId: ana.id,
        mexericaProjectId: projectId,
        generalAccess: 'none',
        title: 'Private agent',
        firstMessage: 'Private conversation',
        messageCount: 0,
        createdAt: now,
        lastActiveAt: now,
      })
      const created = await workflowsCall(ana.token, '', {
        name: 'Private question rehearsal',
        sessionId: definitionSnapshot.sessionId,
        stages,
      })

      expect(created.status).toBe(201)
      const createdId = ((await created.json()) as { id: string }).id
      const started = await workflowsCall(ana.token, `/${createdId}/runs`, {})

      expect(started.status).toBe(201)
      const startedId = ((await started.json()) as { id: string }).id

      await sweepWorkflows(new Date(now.getTime() + 60_000))
      expect((await workflowRuns().findOne({ _id: new ObjectId(startedId) }))?.status).toBe(
        'waiting_approval',
      )
      expect((await workflowsCall(ana.token, `/runs/${startedId}/cancel`, {})).status).toBe(200)
      expect(
        (await workflowsCall(third.token, runQuestion, { ...question, assigneeId: bia.id })).status,
      ).toBe(404)
      expect((await workflowsCall(bia.token)).status).toBe(404)
      expect(
        (await workflowsCall(ana.token, runQuestion, { ...question, assigneeId: third.id })).status,
      ).toBe(404)
      expect(
        (await workflowsCall(ana.token, runQuestion, { ...question, leakedProject: projectId }))
          .status,
      ).toBe(400)
      await projects().updateOne({ _id: projectId, teamId }, { $set: { visibility: 'team' } })
      expect(
        (
          await workflowsCall(bia.token, runQuestion, {
            ...question,
            assigneeId: ana.id,
          })
        ).status,
      ).toBe(409)
      const incompatible = await seedRun()

      await workflowRuns().updateOne(
        { _id: incompatible },
        { $set: { 'definitionSnapshot.stages.1.key': 'another-agent-step' } },
      )
      expect(
        (await workflowsCall(ana.token, commandFor(incompatible, 'person-question'), question))
          .status,
      ).toBe(409)
      expect((await workflowsCall(ana.token, commandFor(incompatible, 'cancel'), {})).status).toBe(
        200,
      )
      await projects().updateOne({ _id: projectId, teamId }, { $set: { visibility: 'private' } })
      await agentConversations().updateOne(roomFilter, { $set: { generalAccess: 'view' } })
      expect((await workflowsCall(ana.token, runQuestion, question)).status).toBe(409)
      await agentConversations().updateOne(roomFilter, { $set: { generalAccess: 'none' } })
      const requests = await Promise.all([
        workflowsCall(ana.token, runQuestion, question),
        workflowsCall(ana.token, runQuestion, question),
      ])

      expect(requests.map((response) => response.status).sort((a, b) => a - b)).toEqual([204, 409])
      const waiting = await workflowsCall(ana.token)

      expect(waiting.status).toBe(200)
      expect(await waiting.json()).toMatchObject({
        runs: expect.arrayContaining([
          expect.objectContaining({
            personQuestion: { status: 'waiting', question: question.question },
          }),
        ]),
      })
      const waitingItems = await waitingWorkflowRuns({ teamId, userId: ana.id }, 'ADMINISTRATOR')

      expect(waitingItems).toEqual([
        expect.objectContaining({ kind: 'workflow_question', detail: 'waiting' }),
      ])
      expect(
        (await workflowsCall(ana.token, commandFor(runId, 'decide'), { decision: 'approve' }))
          .status,
      ).toBe(409)
      expect(
        (await workflowsCall(ana.token, runQuestion, { action: 'continue', version: 2 })).status,
      ).toBe(409)

      const { items } = await list(bia.token)

      expect(items).toHaveLength(1)
      const task = items[0]!

      expect(task).toMatchObject({
        side: 'received',
        title: question.question,
        description: '',
        question: { field: question.field, answer: null },
      })
      expect((await list(ana.token)).items[0]?.side).toBe('sent')
      const rendered = JSON.stringify(task)

      for (const privatePart of [
        projectId,
        runId.toHexString(),
        'Private',
        definitionSnapshot.sessionId,
      ])
        expect(rendered).not.toContain(privatePart)
      expect((await invoke(teamId, third.token, '/' + task.id)).status).toBe(404)

      const change = '/' + task.id + '/change'

      expect((await invoke(teamId, bia.token, change, command('complete', 1))).status).toBe(409)
      expect(
        (await invoke(teamId, bia.token, change, { ...command('answer', 1), answer: -1 })).status,
      ).toBe(400)
      expect(
        (await invoke(teamId, ana.token, change, { ...command('answer', 1), answer: 123 })).status,
      ).toBe(409)
      const ordinary = await assignment(teamId, ana.token, input(bia.id, one.joinedAt))

      expect(
        (
          await invoke(
            teamId,
            bia.token,
            '/' + ordinary.task.id + '/change',
            command('complete', 1),
          )
        ).status,
      ).toBe(200)
      expect((await workflowRuns().findOne({ _id: runId }))?.status).toBe('waiting_approval')

      const answer = { ...command('answer', 1), answer: 123.45 }
      const duplicate = { ...command('answer', 1), answer: 987 }
      const bAgain = await createUserSession(bia.id)
      const response = await invoke(teamId, bAgain, change, answer)

      expect(response.status).toBe(200)
      expect((await invoke(teamId, bAgain, change, duplicate)).status).toBe(409)
      expect((await invoke(teamId, bAgain, change, answer)).status).toBe(200)
      expect((await workflowRuns().findOne({ _id: runId }))?.status).toBe('waiting_approval')
      const review = (await (await workflowsCall(ana.token)).json()) as {
        runs: { personQuestion: { status: string; answer: string; version: number } }[]
      }
      const ready = review.runs.find(
        (run) => run.personQuestion?.status === 'answered',
      )!.personQuestion

      expect(ready).toMatchObject({ status: 'answered', answer: '123.45 BRL' })
      const answeredItems = await waitingWorkflowRuns({ teamId, userId: ana.id }, 'ADMINISTRATOR')

      expect(answeredItems[0]).toMatchObject({ kind: 'workflow_question', detail: 'answered' })
      expect(answeredItems[0]?.key).not.toEqual(waitingItems[0]?.key)
      expect(
        (
          await workflowsCall(ana.token, runQuestion, {
            action: 'continue',
            version: ready.version - 1,
          })
        ).status,
      ).toBe(409)
      const continueRun = () =>
        workflowsCall(ana.token, runQuestion, { action: 'continue', version: ready.version })

      await agentConversations().updateOne(roomFilter, { $set: { participantIds: [third.id] } })
      expect((await continueRun()).status).toBe(409)
      expect((await workflowRuns().findOne({ _id: runId }))?.status).toBe('waiting_approval')
      await agentConversations().updateOne(roomFilter, { $unset: { participantIds: '' } })
      const continuations = await Promise.all([continueRun(), continueRun()])

      expect(continuations.map((result) => result.status).sort((a, b) => a - b)).toEqual([204, 409])
      const advanced = await workflowRuns().findOne({ _id: runId })

      expect(advanced).toMatchObject({
        stageIndex: 1,
        askedByOthers: true,
        reviewedAnswer: { stageIndex: 1, text: 'What budget was released?\n123.45 BRL' },
      })
      expect(advanced?.personQuestionId).toBeUndefined()
      expect(advanced?.personQuestionBy).toBeUndefined()
      expect(advanced && (await mayDeliverReviewedAnswer(advanced))).toBe(true)
      await agentConversations().updateOne(roomFilter, { $set: { generalAccess: 'view' } })
      expect(advanced && (await mayDeliverReviewedAnswer(advanced))).toBe(false)
      await agentConversations().updateOne(roomFilter, { $set: { generalAccess: 'none' } })
      expect(advanced?.history.filter((row) => row.decision === 'approve')).toHaveLength(1)
      expect(
        stagePrompt({
          runId: 'run',
          effectKey: 'step',
          title: 'Use the value',
          instructions: '',
          reviewedAnswer: advanced?.reviewedAnswer?.text,
        }),
      ).toContain('<reviewed-answer>')

      const cancelled = await seedRun()
      const cancelPath = commandFor(cancelled, 'person-question')
      const choices = { ...question, field: { kind: 'choice', options: ['A', 'B'] } }

      expect((await workflowsCall(ana.token, cancelPath, choices)).status).toBe(204)
      const cancelTask = (await list(bia.token)).items.find((item) => item.status === 'todo')!
      const cancelChange = '/' + cancelTask.id + '/change'

      expect(
        (await invoke(teamId, bia.token, cancelChange, { ...command('answer', 1), answer: 2 }))
          .status,
      ).toBe(400)
      // A legacy linked round rejects back to an ordinary approval. It must notify any reviewer.
      const earlier = {
        key: 'earlier',
        kind: 'human_approval',
        title: 'Earlier approval',
        prompt: 'Earlier?',
        timeoutMinutes: 10,
      } as const

      await workflowRuns().updateOne(
        { _id: cancelled },
        {
          $set: {
            stageIndex: 1,
            'definitionSnapshot.stages': [
              earlier,
              { ...stages[0]!, onReject: earlier.key },
              stages[1]!,
            ],
          },
        },
      )
      expect(
        (await workflowsCall(ana.token, commandFor(cancelled, 'decide'), { decision: 'reject' }))
          .status,
      ).toBe(200)
      const returned = await workflowRuns().findOne({ _id: cancelled })

      expect(returned).toMatchObject({ stageIndex: 0, status: 'waiting_approval' })
      expect(returned?.personQuestionBy).toBeUndefined()
      expect(returned?.personQuestionId).toBeUndefined()
      await projects().updateOne({ _id: projectId, teamId }, { $set: { visibility: 'team' } })
      expect(await waitingWorkflowRuns({ teamId, userId: third.id }, 'EDITOR')).toEqual([
        expect.objectContaining({ kind: 'workflow_waiting', runId: cancelled.toHexString() }),
      ])
      await projects().updateOne({ _id: projectId, teamId }, { $set: { visibility: 'private' } })
      expect((await workflowsCall(ana.token, commandFor(cancelled, 'cancel'), {})).status).toBe(200)
      expect((await list(bia.token)).items.find((item) => item.id === cancelTask.id)?.status).toBe(
        'cancelled',
      )
      expect(
        (await invoke(teamId, bia.token, cancelChange, { ...command('answer', 1), answer: 0 }))
          .status,
      ).toBe(409)

      const removed = await seedRun()
      const removePath = commandFor(removed, 'person-question')

      expect((await workflowsCall(ana.token, removePath, choices)).status).toBe(204)
      const removedTask = (await list(bia.token)).items.find((item) => item.status === 'todo')!

      expect(await removeUserFromTeam(teamId, bia.id, ana.id)).toBe('removed')
      expect((await invoke(teamId, bia.token, '/' + removedTask.id)).status).toBe(403)
      await addUserToTeam(teamId, bia.id, 'EDITOR')
      expect((await invoke(teamId, bia.token, '/' + removedTask.id)).status).toBe(404)
      expect(
        (await workflowsCall(ana.token, commandFor(removed, 'decide'), { decision: 'approve' }))
          .status,
      ).toBe(409)
      expect((await workflowRuns().findOne({ _id: removed }))?.status).toBe('waiting_approval')
      expect((await sharedTasks().findOne({ _id: new ObjectId(removedTask.id) }))?.status).toBe(
        'cancelled',
      )
    } finally {
      delete config.mexericaSharedTasks.questionPilotTeam
      config.mexericaWorkflows = savedWorkflows
      await agentConversations().deleteOne({ teamId, sessionId: definitionSnapshot.sessionId })
    }
  })

  test('two views share one durable item; others cannot see, edit, cancel, or obtain its receipt', async () => {
    const [a, b, c, d, viewer] = await Promise.all([
      person('A'),
      person('B'),
      person('C'),
      person('D'),
      person('Observador'),
    ])
    const one = await team(c, [
      { userId: a.userId, role: 'EDITOR' },
      { userId: b.userId, role: 'EDITOR' },
      { userId: viewer.userId, role: 'VIEWER' },
    ])
    const two = await team(d, [{ userId: a.userId, role: 'EDITOR' }])
    const body = input(b.id, one.joinedAt)

    expect((await invoke(one.id, a.token, '/capability')).status).toBe(404)
    expect((await invoke(one.id, a.token, '', body)).status).toBe(404)
    selectPair(one.id, a.id, b.id)
    expect(await (await invoke(one.id, a.token, '/capability')).json()).toMatchObject({
      read: true,
      write: true,
    })
    const roster = await invoke(one.id, a.token, '/recipients')
    const bot = signNuphosToken(a.id, 60)

    expect(roster.status).toBe(200)
    expect(await roster.json()).toEqual({
      recipients: [{ id: b.id, name: 'B', joinedAt: one.joinedAt }],
    })
    expect(await (await invoke(one.id, b.token, '/recipients')).json()).toEqual({
      recipients: [{ id: a.id, name: 'A', joinedAt: one.joinedAt }],
    })
    expect((await invoke(two.id, a.token, '/capability')).status).toBe(404)
    expect((await invoke(one.id, c.token, '/capability')).status).toBe(404)
    expect((await invoke(one.id, c.token, '/recipients')).status).toBe(404)
    expect((await invoke(one.id, a.token, '', { ...body, assigneeId: c.id })).status).toBe(404)
    expect((await invoke(one.id, c.token, '', input(a.id, one.joinedAt))).status).toBe(404)
    expect((await invoke(one.id, bot, '/capability')).status).toBe(403)
    expect((await invoke(one.id, viewer.token, '/capability')).status).toBe(404)
    expect((await invoke(one.id, a.token, '', { ...body, assigneeId: viewer.id })).status).toBe(404)
    expect((await invoke(one.id, a.token, '', { ...body, assigneeId: a.id })).status).toBe(404)
    const [{ receipt, task }, replay] = await Promise.all([
      assignment(one.id, a.token, body),
      assignment(one.id, a.token, body),
    ])
    const id = `/${receipt.id}`

    expect(task).toMatchObject({ id: receipt.id, side: 'sent', status: 'todo', unseen: false })
    expect(replay.receipt).toEqual(receipt)
    expect(await sharedTasks().countDocuments({ teamId: one.oid })).toBe(1)
    expect((await invoke(one.id, a.token, '', { ...body, title: 'Outra tarefa' })).status).toBe(409)
    expect(await (await invoke(one.id, b.token)).json()).toMatchObject({
      items: [{ id: receipt.id, side: 'received', status: 'todo', unseen: true }],
    })
    expect((await invoke(one.id, c.token)).status).toBe(404)
    expect((await invoke(one.id, c.token, id)).status).toBe(404)
    expect((await invoke(one.id, c.token, `${id}/change`, command('cancel', 1))).status).toBe(404)
    expect((await invoke(one.id, c.token, `${id}/seen`, { version: 1 })).status).toBe(404)
    expect((await invoke(one.id, d.token, id)).status).toBe(403)
    expect((await invoke(two.id, a.token, id)).status).toBe(404)
    expect((await invoke(one.id, b.token, `${id}/change`, command('cancel', 1))).status).toBe(409)
    expect((await invoke(one.id, a.token, `${id}/change`, command('complete', 1))).status).toBe(409)
    expect(
      await (await invoke(one.id, b.token, `${id}/seen`, { version: 1 })).json(),
    ).toMatchObject({
      status: 'todo',
      unseen: false,
      revision: 1,
    })
    const edit = {
      ...command('edit', 1),
      text: { title: 'Revisar orçamento fictício', description: '' },
    }

    expect((await invoke(one.id, a.token, `${id}/change`, edit)).status).toBe(200)
    expect(
      await (await invoke(one.id, b.token, `${id}/seen`, { version: 1 })).json(),
    ).toMatchObject({
      title: edit.text.title,
      status: 'todo',
      unseen: true,
      revision: 2,
    })
    expect((await invoke(one.id, b.token, `${id}/change`, command('start', 2))).status).toBe(200)
    expect(
      (
        await invoke(one.id, a.token, `${id}/change`, {
          ...edit,
          revision: 3,
          key: crypto.randomUUID(),
        })
      ).status,
    ).toBe(409)
    const state = await Promise.all([
      invoke(one.id, a.token, `${id}/change`, command('cancel', 3)),
      invoke(one.id, b.token, `${id}/change`, command('complete', 3)),
    ])

    expect(state.map((response) => response.status).sort((x, y) => x - y)).toEqual([200, 409])
    type Detail = Awaited<ReturnType<typeof taskDetail>>
    const detailA = (await (await invoke(one.id, a.token, id)).json()) as Detail
    const detailB = (await (await invoke(one.id, b.token, id)).json()) as Detail

    expect(detailA).toMatchObject({ revision: 4, status: detailB.status, history: detailB.history })
    expect(detailA.history).toHaveLength(4)
    expect(JSON.stringify(detailA.history)).not.toContain(body.title)
    for (const collection of [
      'agent_conversations',
      'agent_runs',
      'agent_triggers',
      'agent_reminders',
    ]) {
      expect(await db().collection(collection).countDocuments({})).toBe(0)
    }
    selectPair(one.id, a.id, c.id)
    expect(await (await invoke(one.id, a.token)).json()).toEqual({ items: [] })
    expect((await invoke(one.id, a.token, id)).status).toBe(404)
    expect((await invoke(one.id, b.token, '/capability')).status).toBe(404)
  })

  test('removal, voluntary exit and demotion prevent old membership from returning', async () => {
    const [a, b, admin] = await Promise.all([person('A'), person('B'), person('Gestora')])
    const one = await team(admin, [
      { userId: a.userId, role: 'EDITOR' },
      { userId: b.userId, role: 'EDITOR' },
    ])

    selectPair(one.id, a.id, b.id)
    const first = await assignment(one.id, a.token, input(b.id, one.joinedAt))
    const second = await assignment(one.id, a.token, input(b.id, one.joinedAt))
    const id = `/${first.receipt.id}`
    const done = `/${second.receipt.id}`

    expect((await invoke(one.id, b.token, `${done}/change`, command('complete', 1))).status).toBe(
      200,
    )
    expect((await updateTeamMemberRole(one.id, b.id, 'VIEWER', admin.id)).kind).toBe('updated')
    expect(await (await invoke(one.id, a.token, '/recipients')).json()).toEqual({ recipients: [] })
    expect((await updateTeamMemberRole(one.id, b.id, 'EDITOR', admin.id)).kind).toBe('updated')
    expect((await invoke(one.id, b.token, id)).status).toBe(404)
    expect((await invoke(one.id, b.token, done)).status).toBe(404)
    expect(await (await invoke(one.id, a.token, done)).json()).toMatchObject({
      status: 'done',
      revision: 2,
    })
    expect(await (await invoke(one.id, a.token, id)).json()).toMatchObject({
      status: 'cancelled',
      revision: 2,
      history: [{ type: 'create' }, { type: 'participant_unavailable', by: 'system' }],
    })
    const race = await Promise.all([
      invoke(one.id, a.token, '', input(b.id, one.joinedAt)),
      removeUserFromTeam(one.id, b.id, admin.id),
    ])

    expect(race[1]).toBe('removed')
    expect([200, 404]).toContain(race[0].status)
    expect(await sharedTasks().countDocuments({ teamId: one.oid, status: 'todo' })).toBe(0)
    expect(await addUserToTeam(one.id, b.id, 'EDITOR')).toBe(true)
    expect(await (await invoke(one.id, b.token)).json()).toEqual({ items: [] })
    expect((await invoke(one.id, a.token, '', input(b.id, one.joinedAt))).status).toBe(404)
    const current = await teams().findOne({ _id: one.oid })
    const joined = current?.members.find((m) => m.userId.equals(b.userId) && !m.deletedAt)?.joinedAt
    const third = await assignment(one.id, b.token, input(a.id, one.joinedAt))

    expect(joined?.toISOString()).not.toBe(one.joinedAt)
    expect(await leaveTeam(one.id, b.id)).toBe('left')
    expect(await (await invoke(one.id, a.token, `/${third.receipt.id}`)).json()).toMatchObject({
      status: 'cancelled',
    })
  })

  test('off and read-only do not mutate; an erased team or account leaves no task or receipt', async () => {
    const [a, b, c] = await Promise.all([person('A'), person('B'), person('C')])
    const one = await team(a, [{ userId: b.userId, role: 'EDITOR' }])
    const two = await team(a, [{ userId: c.userId, role: 'EDITOR' }])

    selectPair(one.id, a.id, b.id)
    selectPair(two.id, a.id, c.id)
    const first = await assignment(one.id, a.token, input(b.id, one.joinedAt))
    const second = await assignment(two.id, a.token, input(c.id, two.joinedAt))
    const archive = await exportTeam(one.id)

    try {
      const parts = unzipSync(readFileSync(archive.path))
      const exported = Object.values(parts)
        .map((part) => strFromU8(part))
        .join('\n')

      expect(exported).not.toContain('Conferir orçamento fictício')
      expect(exported).not.toContain(first.receipt.id)
      expect(Object.keys(parts).join('\n')).not.toContain(SHARED_TASK_DATA.collection)
    } finally {
      archive.dispose()
    }
    Object.assign(config.mexericaSharedTasks, { read: false, write: false })
    expect((await invoke(one.id, a.token, '/capability')).status).toBe(404)
    Object.assign(config.mexericaSharedTasks, { read: false, write: true })
    expect((await invoke(one.id, a.token, '/capability')).status).toBe(404)
    expect((await invoke(one.id, a.token, '', input(b.id, one.joinedAt))).status).toBe(404)
    Object.assign(config.mexericaSharedTasks, { read: true, write: false })
    expect(await (await invoke(one.id, a.token, '/capability')).json()).toMatchObject({
      read: true,
      write: false,
    })
    expect(
      (await invoke(one.id, b.token, `/${first.receipt.id}/seen`, { version: 1 })).status,
    ).toBe(404)
    expect(
      (await invoke(one.id, a.token, `/${first.receipt.id}/change`, command('cancel', 1))).status,
    ).toBe(404)
    expect((await invoke(one.id, a.token, `/${first.receipt.id}`)).status).toBe(200)
    Object.assign(config.mexericaSharedTasks, { write: true })
    const gone = new Date(Date.now() - TEAM_RETENTION_MS - 10_000)
    const deletion = await Promise.all([
      deleteTeam(one.id, a.id, []),
      invoke(one.id, a.token, '', input(b.id, one.joinedAt)),
    ])

    expect(deletion[0]).toBe('deleted')
    expect([200, 403, 404]).toContain(deletion[1].status)
    await teams().updateOne({ _id: one.oid }, { $set: { deletedAt: gone } })
    await db()
      .collection('account_deletion_requests')
      .insertOne({
        _id: c.id as never,
        requestedAt: gone,
        dueAt: gone,
        status: 'requested',
      })
    await users().updateOne({ _id: c.userId }, { $set: { deletedAt: gone } })
    expect((await invoke(two.id, a.token, `/${second.receipt.id}`)).status).toBe(404)
    await users().deleteOne({ _id: c.userId })
    const result = await eraseDueMexericaData(new Date(), [SHARED_TASK_DATA])

    expect(result).toMatchObject({ teams: 1, accounts: 1, failed: 0 })
    expect(await sharedTasks().countDocuments({ teamId: { $in: [one.oid, two.oid] } })).toBe(0)
    expect((await invoke(two.id, a.token, '', input(c.id, two.joinedAt))).status).toBe(404)
  })

  test('a session removed after authentication cannot write in the task transaction', async () => {
    const [a, b] = await Promise.all([person('A'), person('B')])
    const one = await team(a, [{ userId: b.userId, role: 'EDITOR' }])

    selectPair(one.id, a.id, b.id)
    const first = await assignment(one.id, a.token, input(b.id, one.joinedAt))
    const auth = await authenticateSession(b.token)

    if (!auth?.sessionId) throw new Error('Expected live synthetic session')
    const actor = { teamId: one.oid, userId: b.userId, sessionId: auth.sessionId }
    const taskId = new ObjectId(first.receipt.id)

    expect(
      (await userSessions().deleteOne({ _id: new ObjectId(auth.sessionId) })).deletedCount,
    ).toBe(1)
    await expect(createSharedTask(actor, input(a.id, one.joinedAt))).rejects.toMatchObject({
      status: 404,
    })
    await expect(
      changeSharedTask(actor, taskId, { ...command('start', 1), action: 'start' }),
    ).rejects.toMatchObject({ status: 404 })
    await expect(seeSharedTask(actor, taskId, 1)).rejects.toMatchObject({ status: 404 })
    expect(await sharedTasks().countDocuments({ teamId: one.oid })).toBe(1)
    expect(await sharedTasks().findOne({ _id: taskId })).toMatchObject({
      revision: 1,
      assignee: { seenVersion: 0 },
    })
  })

  test('the deadline blocks both directions, replay and read marks before identity removal', async () => {
    const [a, b] = await Promise.all([person('A'), person('B')])
    const one = await team(a, [{ userId: b.userId, role: 'EDITOR' }])

    selectPair(one.id, a.id, b.id)
    const requests = db().collection<{ _id: string; dueAt: Date; status: string }>(
      'account_deletion_requests',
    )
    const due = new Date()
    const out = input(b.id, one.joinedAt)
    const back = input(a.id, one.joinedAt)

    await requests.insertOne({
      _id: b.id,
      dueAt: new Date(due.getTime() + 60_000),
      status: 'in_progress',
    })
    const sent = await assignment(one.id, a.token, out)
    const returned = await assignment(one.id, b.token, back)
    const sentPath = `/${sent.receipt.id}`
    const backPath = `/${returned.receipt.id}`
    const snapshot = await sharedTasks().find({ teamId: one.oid }).sort({ _id: 1 }).toArray()

    await requests.updateOne({ _id: b.id }, { $set: { dueAt: due } })
    expect(await authenticateSession(b.token)).toMatchObject({ user: { id: b.id } })
    const denied = await Promise.all([
      invoke(one.id, a.token, '', input(b.id, one.joinedAt)),
      invoke(one.id, b.token, '', input(a.id, one.joinedAt)),
      invoke(one.id, a.token, '', out),
      invoke(one.id, b.token, '', back),
      invoke(one.id, a.token, `${sentPath}/change`, command('cancel', 1)),
      invoke(one.id, b.token, `${sentPath}/change`, command('start', 1)),
      invoke(one.id, a.token, `${backPath}/seen`, { version: 1 }),
      invoke(one.id, b.token, `${sentPath}/seen`, { version: 1 }),
    ])

    expect(denied.map(({ status }) => status)).toEqual(Array(8).fill(404))
    expect(await sharedTasks().find({ teamId: one.oid }).sort({ _id: 1 }).toArray()).toEqual(
      snapshot,
    )
    const race = await Promise.all([
      eraseDueMexericaData(due, [SHARED_TASK_DATA]),
      invoke(one.id, a.token, '', input(b.id, one.joinedAt)),
      invoke(one.id, b.token, '', input(a.id, one.joinedAt)),
      invoke(one.id, a.token, `${sentPath}/change`, command('cancel', 1)),
      invoke(one.id, b.token, `${backPath}/seen`, { version: 1 }),
    ])

    expect(race[0]).toMatchObject({ failed: 0 })
    expect(race.slice(1).map((result) => (result as Response).status)).toEqual([404, 404, 404, 404])
    expect(await sharedTasks().countDocuments({ teamId: one.oid })).toBe(0)
    expect((await invoke(one.id, a.token, sentPath)).status).toBe(404)
    expect(await (await invoke(one.id, a.token)).json()).toEqual({ items: [] })
    expect(await authenticateSession(b.token)).toMatchObject({ user: { id: b.id } })
  })

  test('records one aggregate failure or conflict, never content, identifiers or replay', async () => {
    const [a, b] = await Promise.all([person('A'), person('B')])
    const one = await team(a, [{ userId: b.userId, role: 'EDITOR' }])

    selectPair(one.id, a.id, b.id)
    const body = input(b.id, one.joinedAt)
    const count = spyOn(metricsRegistry().sharedTaskFailures, 'add')

    try {
      await assignment(one.id, a.token, body)
      await assignment(one.id, a.token, body)
      expect((await invoke(one.id, a.token, '', { ...body, title: 'Outro título' })).status).toBe(
        409,
      )
      expect((await invoke(one.id, a.token, '', { ...body, title: '' })).status).toBe(400)
      expect(count.mock.calls).toEqual([
        [1, { outcome: 'conflict' }],
        [1, { outcome: 'error' }],
      ])
    } finally {
      count.mockRestore()
    }
  })

  test('the Mongo clock keeps fast and slow replicas consistent before and after purging', async () => {
    const [a, b] = await Promise.all([person('A'), person('B')])
    const one = await team(a, [{ userId: b.userId, role: 'EDITOR' }])
    const requests = db().collection<{ _id: string; dueAt: Date; status: string }>(
      'account_deletion_requests',
    )
    const mongoNow = (await db().command({ hello: 1 })).localTime as Date
    const fast = new Date(mongoNow.getTime() + 120_000)
    const slow = new Date(mongoNow.getTime() - 120_000)
    const future = new Date(mongoNow.getTime() + 60_000)
    const due = new Date(mongoNow.getTime() - 1_000)
    const body = input(b.id, one.joinedAt)

    selectPair(one.id, a.id, b.id)
    await requests.insertOne({ _id: b.id, dueAt: future, status: 'requested' })

    try {
      setSystemTime(fast)
      const { receipt } = await assignment(one.id, a.token, body)
      const path = `/${receipt.id}`

      setSystemTime(slow)
      expect((await invoke(one.id, b.token, `${path}/seen`, { version: 1 })).status).toBe(200)
      await requests.updateOne({ _id: b.id }, { $set: { dueAt: due } })
      expect((await invoke(one.id, a.token, '', body)).status).toBe(404)
      expect((await invoke(one.id, b.token, `${path}/change`, command('start', 1))).status).toBe(
        404,
      )
      expect((await invoke(one.id, b.token, `${path}/seen`, { version: 1 })).status).toBe(404)

      setSystemTime(fast)
      expect((await eraseDueMexericaData(mongoNow, [SHARED_TASK_DATA])).failed).toBe(0)
      expect(await sharedTasks().countDocuments({ teamId: one.oid })).toBe(0)

      setSystemTime(slow)
      expect(await authenticateSession(b.token)).toMatchObject({ user: { id: b.id } })
      expect((await invoke(one.id, a.token, '', input(b.id, one.joinedAt))).status).toBe(404)
      expect((await invoke(one.id, b.token, '', input(a.id, one.joinedAt))).status).toBe(404)
      expect(await sharedTasks().countDocuments({ teamId: one.oid })).toBe(0)
    } finally {
      setSystemTime()
    }
  })

  test('closed tasks expire from closure, including history and receipts; open tasks never expire', async () => {
    const [a, b, c] = await Promise.all([person('A'), person('B'), person('C')])
    const one = await team(a, [{ userId: b.userId, role: 'EDITOR' }])
    const other = await team(a, [{ userId: c.userId, role: 'EDITOR' }])

    selectPair(one.id, a.id, b.id)
    selectPair(other.id, a.id, c.id)
    const original = input(b.id, one.joinedAt)
    const expired = (await assignment(one.id, a.token, original)).receipt.id
    const fresh = (await assignment(one.id, b.token, input(a.id, one.joinedAt))).receipt.id
    const open = (await assignment(one.id, a.token, input(b.id, one.joinedAt))).receipt.id
    const departing = (await assignment(other.id, c.token, input(a.id, other.joinedAt))).receipt.id
    const invokeChange = (task: string) => `/${task}/change`
    const beforeClose = (await db().command({ hello: 1 })).localTime as Date

    try {
      setSystemTime(beforeClose.getTime() + 120_000)
      expect(
        (await invoke(one.id, b.token, invokeChange(expired), command('complete', 1))).status,
      ).toBe(200)
      const closed = await sharedTasks().findOne({ _id: new ObjectId(expired) })

      expect(closed?.closedAt?.getTime()).toBeLessThan(closed!.updatedAt.getTime() - 60_000)
    } finally {
      setSystemTime()
    }
    expect((await invoke(one.id, b.token, invokeChange(fresh), command('cancel', 1))).status).toBe(
      200,
    )
    expect(await leaveTeam(other.id, c.id)).toBe('left')
    const ids = [expired, fresh, open, departing].map((value) => new ObjectId(value))
    const mongoNow = (await db().command({ hello: 1 })).localTime as Date
    const limit = mongoNow.getTime() - 90 * 86_400_000

    expect(
      await sharedTasks().countDocuments({
        _id: { $in: [ids[0]!, ids[1]!, ids[3]!] },
        closedAt: { $gte: new Date(mongoNow.getTime() - 60_000), $lte: mongoNow },
      }),
    ).toBe(3)
    await sharedTasks().updateMany(
      { _id: { $in: [ids[2]!, ids[3]!] } },
      { $set: { updatedAt: new Date(limit) } },
    )
    await sharedTasks().updateOne({ _id: ids[3]! }, { $unset: { closedAt: '' } })
    await sharedTasks().updateOne({ _id: ids[0]! }, { $set: { closedAt: new Date(limit) } })
    await sharedTasks().updateOne(
      { _id: ids[1]! },
      { $set: { closedAt: new Date(limit + 60_000), updatedAt: new Date(limit) } },
    )
    expect(await sharedTasks().findOne({ _id: ids[0]! })).toMatchObject({
      history: [{ type: 'create' }, { type: 'complete' }],
      receipts: [{ revision: 1 }, { revision: 2 }],
    })
    try {
      setSystemTime(mongoNow.getTime() + 120_000)
      expect((await invoke(one.id, a.token, `/${fresh}`)).status).toBe(200)
      setSystemTime(mongoNow.getTime() - 120_000)
      for (const participant of [a, b]) {
        expect((await invoke(one.id, participant.token, `/${expired}`)).status).toBe(404)
        expect(
          (await invoke(one.id, participant.token, `/${expired}/seen`, { version: 2 })).status,
        ).toBe(404)
        const list = (await (await invoke(one.id, participant.token)).json()) as {
          items: { id: string }[]
        }
        const byId = (left: string, right: string) => left.localeCompare(right)

        expect(list.items.map(({ id }) => id).sort(byId)).toEqual([fresh, open].sort(byId))
      }
      expect((await invoke(one.id, a.token, '', original)).status).toBe(404)
      const [purge, seen] = await Promise.all([
        SHARED_TASK_DATA.sweep!(mongoNow),
        invoke(one.id, b.token, `/${expired}/seen`, { version: 2 }),
      ])

      expect(purge).toMatchObject({ deletedCount: 2 })
      expect(seen.status).toBe(404)
      expect(await sharedTasks().countDocuments({ _id: { $in: [ids[0]!, ids[3]!] } })).toBe(0)
      expect(await sharedTasks().countDocuments({ _id: { $in: [ids[1]!, ids[2]!] } })).toBe(2)
    } finally {
      setSystemTime()
    }
  })

  test('either account deadline removes both views before erasure without a residual notice', async () => {
    for (const ownerExpires of [true, false]) {
      const [a, b] = await Promise.all([person('A'), person('B')])
      const one = await team(a, [{ userId: b.userId, role: 'EDITOR' }])

      selectPair(one.id, a.id, b.id)
      const sent = (await assignment(one.id, a.token, input(b.id, one.joinedAt))).receipt.id
      const received = (await assignment(one.id, b.token, input(a.id, one.joinedAt))).receipt.id
      const now = (await db().command({ hello: 1 })).localTime as Date
      const requests = db().collection<{ _id: string; dueAt: Date; status: string }>(
        'account_deletion_requests',
      )
      const expires = ownerExpires ? a : b

      await requests.insertOne({
        _id: expires.id,
        dueAt: new Date(now.getTime() + 60_000),
        status: 'requested',
      })
      try {
        setSystemTime(now.getTime() + 120_000)
        expect((await invoke(one.id, a.token, `/${sent}`)).status).toBe(200)
        setSystemTime(now.getTime() - 120_000)
        await requests.updateOne({ _id: expires.id }, { $set: { dueAt: now } })
        for (const participant of [a, b]) {
          expect(await authenticateSession(participant.token)).toMatchObject({
            user: { id: participant.id },
          })
          expect(await (await invoke(one.id, participant.token)).json()).toEqual({ items: [] })
          expect(await (await invoke(one.id, participant.token, '/recipients')).json()).toEqual({
            recipients: [],
          })
          for (const id of [sent, received])
            expect((await invoke(one.id, participant.token, `/${id}`)).status).toBe(404)
        }
        expect(await sharedTasks().countDocuments({ teamId: one.oid })).toBe(2)
        const [, fromA, fromB, change] = await Promise.all([
          eraseDueMexericaData(now, [SHARED_TASK_DATA]),
          invoke(one.id, a.token, `/${sent}`),
          invoke(one.id, b.token, `/${received}`),
          invoke(one.id, b.token, `/${sent}/change`, command('complete', 1)),
        ])

        expect([fromA.status, fromB.status, change.status]).toEqual([404, 404, 404])
        expect(await sharedTasks().countDocuments({ teamId: one.oid })).toBe(0)
      } finally {
        setSystemTime()
      }
    }
  })

  test('eligible team members can assign without pairs, but each task still belongs to two people', async () => {
    const [a, b, c, d, viewer, outsider] = await Promise.all([
      person('Alfa'),
      person('Beta'),
      person('Gama'),
      person('Delta'),
      person('Observador'),
      person('Outra equipe'),
    ])
    const first = await team(a, [
      { userId: b.userId, role: 'EDITOR' },
      { userId: c.userId, role: 'EDITOR' },
      { userId: d.userId, role: 'ADMINISTRATOR' },
      { userId: viewer.userId, role: 'VIEWER' },
    ])
    const second = await team(outsider, [{ userId: b.userId, role: 'EDITOR' }])
    const original = input(b.id, first.joinedAt)
    const subsequent = input(c.id, first.joinedAt)
    const modeBefore = config.mexericaSharedTasks.teamMembers

    try {
      expect((await invoke(first.id, a.token, '/capability')).status).toBe(404)
      config.mexericaSharedTasks.teamMembers = true

      expect((await invoke(first.id, a.token, '/capability')).status).toBe(200)
      const roster = await (await invoke(first.id, a.token, '/recipients')).json()

      expect(roster).toEqual({
        recipients: [
          { id: b.id, name: 'Beta', joinedAt: first.joinedAt },
          { id: d.id, name: 'Delta', joinedAt: first.joinedAt },
          { id: c.id, name: 'Gama', joinedAt: first.joinedAt },
        ],
      })
      expect((await invoke(first.id, viewer.token)).status).toBe(404)
      expect((await invoke(first.id, viewer.token, '/recipients')).status).toBe(404)
      expect((await invoke(first.id, outsider.token)).status).toBe(403)
      expect((await invoke(first.id, signNuphosToken(a.id, 60), '/capability')).status).toBe(403)
      for (const forbidden of [a, viewer, outsider])
        expect(
          (await invoke(first.id, a.token, '', input(forbidden.id, first.joinedAt))).status,
        ).toBe(404)

      const [one, two] = await Promise.all([
        assignment(first.id, a.token, original),
        assignment(first.id, a.token, subsequent),
      ])
      const hidden = `/${one.receipt.id}`

      expect((await assignment(first.id, a.token, original)).receipt).toEqual(one.receipt)
      expect(
        (await invoke(first.id, a.token, '', { ...subsequent, key: original.key })).status,
      ).toBe(409)
      for (const unassigned of [c, d]) {
        expect((await invoke(first.id, unassigned.token, hidden)).status).toBe(404)
        expect(
          (await invoke(first.id, unassigned.token, `${hidden}/change`, command('start', 1)))
            .status,
        ).toBe(404)
        expect(
          (await invoke(first.id, unassigned.token, `${hidden}/seen`, { version: 1 })).status,
        ).toBe(404)
      }
      expect((await invoke(second.id, b.token, hidden)).status).toBe(404)
      expect((await invoke(second.id, b.token, `${hidden}/seen`, { version: 1 })).status).toBe(404)
      expect(await (await invoke(first.id, d.token)).json()).toEqual({ items: [] })
      expect(await (await invoke(first.id, c.token)).json()).toMatchObject({
        items: [{ id: two.receipt.id }],
      })
      expect(
        (await invoke(first.id, b.token, `${hidden}/change`, command('start', 1))).status,
      ).toBe(200)
      await assignment(first.id, c.token, input(d.id, first.joinedAt))
      const at = (await db().command({ hello: 1 })).localTime as Date

      await db()
        .collection<{ _id: string; dueAt: Date }>('account_deletion_requests')
        .insertOne({ _id: b.id, dueAt: at })
      expect((await invoke(first.id, a.token, hidden)).status).toBe(404)
      expect((await invoke(first.id, b.token, hidden)).status).toBe(404)
      expect(await (await invoke(first.id, b.token)).json()).toEqual({ items: [] })
      expect(await (await invoke(first.id, a.token)).json()).toMatchObject({
        items: [{ id: two.receipt.id }],
      })
      expect(await (await invoke(first.id, a.token, '/recipients')).json()).toMatchObject({
        recipients: [{ id: d.id }, { id: c.id }],
      })
      expect((await invoke(first.id, a.token, '', original)).status).toBe(404)
      const [, denied, unrelated] = await Promise.all([
        eraseDueMexericaData(at, [SHARED_TASK_DATA]),
        invoke(first.id, b.token, hidden),
        invoke(first.id, c.token, `/${two.receipt.id}/change`, command('complete', 1)),
      ])

      expect([denied.status, unrelated.status]).toEqual([404, 200])
      expect(await sharedTasks().countDocuments({ teamId: first.oid })).toBe(2)
      expect(await sharedTasks().countDocuments({ _id: new ObjectId(one.receipt.id) })).toBe(0)
      expect((await updateTeamMemberRole(first.id, c.id, 'VIEWER', a.id)).kind).toBe('updated')
      expect((await invoke(first.id, c.token)).status).toBe(404)
      expect(await (await invoke(first.id, d.token)).json()).toMatchObject({
        items: [{ status: 'cancelled' }],
      })
      expect(await (await invoke(first.id, a.token, `/${two.receipt.id}`)).json()).toMatchObject({
        status: 'done',
      })
    } finally {
      config.mexericaSharedTasks.teamMembers = modeBefore
    }
  })

  test('team-wide registration keeps capacity per participant, not per team', async () => {
    const [a, b, c, d] = await Promise.all([person('A'), person('B'), person('C'), person('D')])
    const one = await team(
      a,
      [b, c, d].map(({ userId }) => ({ userId, role: 'EDITOR' })),
    )
    const formerMode = config.mexericaSharedTasks.teamMembers

    try {
      config.mexericaSharedTasks.teamMembers = true
      const { receipt } = await assignment(one.id, a.token, input(b.id, one.joinedAt))
      const row = await sharedTasks().findOne({ _id: new ObjectId(receipt.id) })

      expect(row).not.toBeNull()
      await sharedTasks().insertMany(
        Array.from({ length: 198 }, () => ({ ...row!, _id: new ObjectId(), receipts: [] })),
      )
      const next = await Promise.all([
        invoke(one.id, c.token, '', input(b.id, one.joinedAt)),
        invoke(one.id, d.token, '', input(b.id, one.joinedAt)),
      ])

      expect(next.map(({ status }) => status).sort((x, y) => x - y)).toEqual([200, 409])
      expect(await sharedTasks().countDocuments({ teamId: one.oid })).toBe(200)
      await assignment(one.id, c.token, input(d.id, one.joinedAt))
      expect(await sharedTasks().countDocuments({ teamId: one.oid })).toBe(201)
    } finally {
      config.mexericaSharedTasks.teamMembers = formerMode
    }
  })

  test('homonyms use existing team usernames without showing emails or private ids as labels', async () => {
    const [a, b, c, d, named] = await Promise.all([
      person('Remetente'),
      person('Pessoa'),
      person('Pessoa'),
      person('Pessoa'),
      person('Nome único'),
    ])
    const one = await team(
      a,
      [b, c, d, named].map(({ userId }) => ({ userId, role: 'EDITOR' })),
    )

    await users().updateOne({ _id: b.userId }, { $set: { username: 'pessoa-norte' } })
    await users().updateOne({ _id: c.userId }, { $set: { username: 'pessoa-sul' } })
    await users().updateOne({ _id: d.userId }, { $set: { username: 'invalid@example.invalid' } })
    const formerMode = config.mexericaSharedTasks.teamMembers

    try {
      config.mexericaSharedTasks.teamMembers = true
      const roster = await (await invoke(one.id, a.token, '/recipients')).json()

      expect(roster).toEqual({
        recipients: [
          { id: named.id, name: 'Nome único', joinedAt: one.joinedAt },
          { id: b.id, name: 'Pessoa (@pessoa-norte)', joinedAt: one.joinedAt },
          { id: c.id, name: 'Pessoa (@pessoa-sul)', joinedAt: one.joinedAt },
        ],
      })
      const item = await assignment(one.id, a.token, input(c.id, one.joinedAt))

      expect((await invoke(one.id, b.token, `/${item.receipt.id}`)).status).toBe(404)
      expect((await invoke(one.id, c.token, `/${item.receipt.id}`)).status).toBe(200)
    } finally {
      config.mexericaSharedTasks.teamMembers = formerMode
    }
  })

  test('the list and detail use safe per-participant labels without changing visibility', async () => {
    const [a, b, c, d, third] = await Promise.all([
      person('Pessoa'),
      person('Pessoa'),
      person('private@example.invalid'),
      person('Name <other@example.invalid>'),
      person('Terceiro'),
    ])
    const one = await team(
      a,
      [b, c, d, third].map(({ userId }) => ({ userId, role: 'EDITOR' })),
    )

    await users().updateOne({ _id: a.userId }, { $set: { username: 'pessoa-norte' } })
    await users().updateOne({ _id: b.userId }, { $set: { username: 'pessoa-sul' } })
    await users().updateOne({ _id: c.userId }, { $set: { username: 'equipe-c' } })
    await users().updateOne({ _id: d.userId }, { $set: { username: d.id } })
    const formerMode = config.mexericaSharedTasks.teamMembers

    try {
      config.mexericaSharedTasks.teamMembers = true
      const same = (await assignment(one.id, a.token, input(b.id, one.joinedAt))).receipt.id
      const email = (await assignment(one.id, a.token, input(c.id, one.joinedAt))).receipt.id
      const unsafe = (await assignment(one.id, a.token, input(d.id, one.joinedAt))).receipt.id
      const details = [
        {
          id: same,
          recipient: b,
          sender: 'Pessoa (@pessoa-norte)',
          assignee: 'Pessoa (@pessoa-sul)',
        },
        { id: email, recipient: c, sender: 'Pessoa', assignee: 'equipe-c' },
        { id: unsafe, recipient: d, sender: 'Pessoa', assignee: null },
      ]
      const list = (await (await invoke(one.id, a.token)).json()) as {
        items: { id: string; sender: string | null; assignee: string | null }[]
      }

      for (const { id, recipient, sender, assignee } of details) {
        const labels = { id, assignee }

        expect(list.items.find((item) => item.id === id)).toMatchObject(labels)
        for (const participant of [a, recipient]) {
          const detail = await (await invoke(one.id, participant.token, `/${id}`)).json()

          expect(detail).toMatchObject({ ...labels, sender })
          expect(JSON.stringify(detail)).not.toMatch(/@example\.invalid/)
        }
        expect((await invoke(one.id, third.token, `/${id}`)).status).toBe(404)
      }

      expect(list.items.find((item) => item.id === same)).toMatchObject({
        sender: 'Pessoa (@pessoa-norte)',
      })
      expect(JSON.stringify(list)).not.toMatch(/@example\.invalid/)
      expect(await (await invoke(one.id, third.token)).json()).toEqual({ items: [] })
    } finally {
      config.mexericaSharedTasks.teamMembers = formerMode
    }
  })
})
