import { expect, test } from 'bun:test'
import { Hono } from 'hono'
import { ObjectId } from 'mongodb'

import { errorHandler } from '@/lib/errors'
import { serializeConversationDoc } from '@/routes/agent/transcript'

import { createTaskPlanRoutes, planFilter } from './routes'

import type { TaskPlan } from './plan'
import type { TeamAuthVariables } from '@/middleware/auth'

function harness(auth: Partial<TeamAuthVariables> = {}) {
  const app = new Hono<{ Variables: TeamAuthVariables }>()
  const task = {
    _id: new ObjectId(),
    sessionId: 'task',
    teamId: 'team',
    userId: 'owner',
    participantIds: ['invitee', 'read-only'],
    mexericaTaskPlan: undefined as TaskPlan | undefined,
  }

  app.onError(errorHandler)
  app.use('*', async (c, next) => {
    c.set('sessionId', 'human')
    c.set('teamId', task.teamId)
    c.set('teamRole', 'EDITOR')
    c.set('userId', c.req.header('viewer') ?? task.userId)
    for (const [k, v] of Object.entries(auth)) c.set(k as keyof TeamAuthVariables, v)
    await next()
  })
  app.route(
    '/',
    createTaskPlanRoutes({
      read: async (id, userId, teamId) => {
        if (id !== task.sessionId || userId === 'removed' || teamId !== task.teamId) return null

        return { ...task }
      },
      canReply: async (_, who) => who !== 'read-only',
      save: async (snapshot, actor, next) => {
        const match = planFilter(snapshot, actor)

        expect(match).toMatchObject({
          _id: task._id,
          teamId: task.teamId,
          sessionId: task.sessionId,
          userId: 'owner',
          archivedAt: { $exists: false },
        })
        if (!actor.owner)
          expect(match).toMatchObject({ participantIds: 'invitee', runtimeId: { $exists: false } })
        if (task.mexericaTaskPlan) {
          if (
            !('mexericaTaskPlan.revision' in match) ||
            match['mexericaTaskPlan.revision'] !== task.mexericaTaskPlan.revision
          )
            return false
        } else {
          expect(match).toMatchObject({ mexericaTaskPlan: { $exists: false } })
        }

        task.mexericaTaskPlan = next

        return true
      },
    }),
  )
  const post = (body: object, viewer = 'owner') =>
    app.request('/task', {
      method: 'POST',
      headers: { 'content-type': 'application/json', viewer },
      body: JSON.stringify(body),
    })

  return { task, post, get: (viewer = 'owner') => app.request('/task', { headers: { viewer } }) }
}

const draft = {
  action: 'draft',
  revision: 0,
  goal: 'Ship the guide',
  steps: ['Outline', 'Review', 'Publish'],
}
const evidence = { action: 'submit', evidence: 'Draft 1' }

test('a shared plan requires approval, evidence and acceptance in step order, even after a pause', async () => {
  const { task, post, get } = harness()

  expect(await (await get()).json()).toEqual({
    version: 1,
    supportsReturnReason: true,
    owner: true,
    canSubmit: true,
    plan: null,
  })
  expect((await post(draft)).status).toBe(200)
  expect((await post({ ...evidence, revision: 1 })).status).toBe(409)
  expect((await post({ ...draft, revision: 1, goal: 'Publish guide' })).status).toBe(200)
  expect((await post({ action: 'approve', revision: 1 })).status).toBe(409)
  expect((await post({ action: 'approve', revision: 2 })).status).toBe(200)
  expect((await post({ ...draft, revision: 3 })).status).toBe(409)
  expect((await post({ action: 'accept', revision: 3 })).status).toBe(409)
  expect((await post({ ...evidence, revision: 3 }, 'invitee')).status).toBe(200)
  expect((await post({ action: 'accept', revision: 4 })).status).toBe(200)
  expect((await post({ action: 'pause', revision: 5 })).status).toBe(200)
  expect((await post({ ...evidence, revision: 6 }, 'invitee')).status).toBe(409)
  expect((await post({ action: 'resume', revision: 6 })).status).toBe(200)
  expect((await post({ ...evidence, revision: 7 }, 'invitee')).status).toBe(200)
  expect((await post({ action: 'return', revision: 8 })).status).toBe(200)
  expect((await post({ ...evidence, evidence: 'Reviewed', revision: 9 }, 'invitee')).status).toBe(
    200,
  )
  expect((await post({ action: 'accept', revision: 10 })).status).toBe(200)
  expect((await post({ ...evidence, evidence: 'Published', revision: 11 })).status).toBe(200)
  expect((await post({ action: 'accept', revision: 12 })).status).toBe(200)
  expect((await post({ action: 'cancel', revision: 13 })).status).toBe(409)
  expect(await (await get('read-only')).json()).toEqual({
    version: 1,
    supportsReturnReason: true,
    owner: false,
    canSubmit: false,
    plan: {
      goal: 'Publish guide',
      status: 'completed',
      revision: 13,
      steps: [
        { title: 'Outline', evidence: 'Draft 1', accepted: true },
        {
          title: 'Review',
          evidence: 'Reviewed',
          accepted: true,
          lastReturn: { evidence: 'Draft 1' },
        },
        { title: 'Publish', evidence: 'Published', accepted: true },
      ],
    },
  })
  expect(task.mexericaTaskPlan?.steps[0]?.evidence?.userId).toBe('invitee')
  expect(task.mexericaTaskPlan?.steps[0]?.accepted?.userId).toBe('owner')
  expect(serializeConversationDoc(task)).not.toHaveProperty('mexericaTaskPlan')
})

test('two returns keep only the most recent returned evidence and require a new submission', async () => {
  const { task, post, get } = harness()

  await post(draft)
  await post({ action: 'approve', revision: 1 })
  await post({ ...evidence, revision: 2 }, 'invitee')
  const firstReturn = { action: 'return', revision: 3, reason: '  Add the outline link.  ' }

  expect((await post(firstReturn, 'invitee')).status).toBe(403)
  expect((await post(firstReturn)).status).toBe(200)
  const reader = await (await get('read-only')).json()

  expect(reader).toHaveProperty('plan.steps[0]', {
    title: 'Outline',
    lastReturn: { evidence: 'Draft 1', reason: 'Add the outline link.' },
    accepted: false,
  })
  expect(task.mexericaTaskPlan?.steps[0]?.lastReturn?.evidence.userId).toBe('invitee')
  expect((await post({ action: 'accept', revision: 4 })).status).toBe(409)
  expect((await post({ action: 'return', revision: 4 })).status).toBe(409)

  await post({ ...evidence, evidence: 'Draft 2', revision: 4 }, 'invitee')
  expect((await post(firstReturn)).status).toBe(409)
  const secondReturn = { action: 'return', revision: 5 }
  const results = await Promise.all([post(secondReturn), post(secondReturn)])

  expect(results.map((result) => result.status).toSorted((a, b) => a - b)).toEqual([200, 409])
  expect((await post({ action: 'accept', revision: 6 })).status).toBe(409)
  await post({ ...evidence, evidence: 'Draft 3', revision: 6 }, 'invitee')
  const accepted = await post({ action: 'accept', revision: 7 })

  expect(accepted.status).toBe(200)
  expect(await accepted.json()).toHaveProperty('plan.steps[0]', {
    title: 'Outline',
    evidence: 'Draft 3',
    lastReturn: { evidence: 'Draft 2' },
    accepted: true,
  })
})

test('only an app session with the right role can submit or review a plan', async () => {
  for (const auth of [
    { agentRun: true as const },
    { sessionId: undefined },
    { previewConversationOwnerUserId: 'owner' },
    { cliToken: { id: 'auth', kind: 'personal' as const, name: 'test' } },
  ]) {
    const { get, post } = harness(auth)

    expect((await get()).status).toBe(403)
    expect((await post(draft)).status).toBe(403)
  }
  expect((await harness({ teamRole: 'VIEWER' }).post(draft)).status).toBe(403)
  expect((await harness({ teamId: 'other' }).get()).status).toBe(404)
  const { post, get } = harness()

  expect((await get('removed')).status).toBe(404)
  expect((await post(draft, 'invitee')).status).toBe(403)
  await post(draft)
  expect((await post({ action: 'approve', revision: 1 }, 'invitee')).status).toBe(403)
  await post({ action: 'approve', revision: 1 })
  for (const viewer of ['read-only', 'uninvited'])
    expect((await post({ ...evidence, revision: 2 }, viewer)).status).toBe(403)
  await post({ ...evidence, revision: 2 }, 'invitee')
  for (const action of ['pause', 'accept', 'return', 'cancel'])
    expect((await post({ action, revision: 3 }, 'invitee')).status).toBe(403)
  expect((await post({ action: 'cancel', revision: 3 })).status).toBe(200)
  expect((await post({ action: 'resume', revision: 4 })).status).toBe(409)
})

test('malformed drafts and concurrent requests cannot insert, replace or skip evidence', async () => {
  const { post } = harness()

  for (const bad of [
    { ...draft, steps: [' '] },
    { ...draft, steps: Array.from({ length: 21 }, () => 'Step') },
    { ...draft, approved: true },
    { ...evidence, revision: 1, evidence: '   ' },
    { ...evidence, revision: 1, evidence: 'x'.repeat(1201) },
    { action: 'return', revision: 1, reason: '   ' },
    { action: 'return', revision: 1, reason: 'One\nTwo' },
    { action: 'return', revision: 1, reason: 'x'.repeat(301) },
    { action: 'return', revision: 1, reason: null },
    { action: 'return', revision: 1, evidence: 'Injected evidence' },
    { action: 'accept', revision: 1, reason: 'Wrong action' },
  ])
    expect((await post(bad)).status).toBe(400)

  await post(draft)
  await post({ action: 'approve', revision: 1 })
  const results = await Promise.all(
    ['owner', 'invitee'].map((who) => post({ ...evidence, revision: 2 }, who)),
  )

  const statuses = results.map((result) => result.status)

  expect(statuses.toSorted((a, b) => a - b)).toEqual([200, 409])
  expect((await post({ ...evidence, revision: 3 })).status).toBe(409)
})
