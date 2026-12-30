import { randomUUID } from 'node:crypto'
import { afterAll, beforeAll, describe, expect, test } from 'bun:test'
import { Hono } from 'hono'
import { ObjectId } from 'mongodb'

import { config } from '@/config'
import { agentConversations } from '@/lib/agent/db/shared'
import { agentTriggers } from '@/lib/agent/trigger-db'
import { triggerMetadata } from '@/lib/agent/trigger-executor'
import { readTriggerHistory } from '@/lib/agent/trigger-history'
import { getTrigger, listTriggers, updateTrigger } from '@/lib/agent/trigger-service'
import { closeDb, connectDb } from '@/lib/db'
import { AppError } from '@/lib/errors'
import { teams, users } from '@/lib/identity/shared'
import { openNewsRun, settleNewsRuns } from '@/mexerica/news-only/runs'
import { opId, services } from '@/mexerica/personal-areas-tools/run-shared'
import { eraseTeamPersonalTasks } from '@/mexerica/personal-tasks/store'

import { createSavingsTrialRoutes } from './routes'

import type { TeamAuthVariables } from '@/lib/identity/request-variables'

const id = new ObjectId()
const team = new ObjectId()
const member = new ObjectId()
const stranger = new ObjectId()
const sessionId = randomUUID()
const taskId = randomUUID()
const owner = { teamId: team.toHexString(), userId: member.toHexString() }
const scope = { ...owner, server: config.auth.publicBaseUrl }
const trialPath = `/${id.toHexString()}/trial`
const row = async () => (await agentTriggers().findOne({ _id: id }))!

async function readTrial() {
  const response = await app().request(trialPath)

  expect(response.status).toBe(200)

  return (await response.json()) as { trial: { id: string; state: string; taskId?: string } }
}

function app(userId = owner.userId, agent = false) {
  const server = new Hono<{ Variables: TeamAuthVariables }>()

  server.use('*', async (c, next) => {
    c.set('userId', userId)
    c.set('teamId', owner.teamId)
    if (agent) c.set('agentRun', true)
    await next()
  })
  server.onError((error) => {
    if (error instanceof AppError) return new Response(null, { status: error.status })
    throw error
  })
  server.route('/', createSavingsTrialRoutes())

  return server
}

const start = () =>
  app().request(trialPath, {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify({ taskId, consent: true }),
  })
const discard = (trial: string) =>
  app().request(trialPath, {
    method: 'DELETE',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify({ id: trial }),
  })

const newTask = () =>
  services().tasks.apply(scope, {
    kind: 'item.create',
    id: taskId,
    opId: opId(),
    fields: { title: 'Fixture title', due: null, listId: 'inbox', priority: 'none' },
  })

async function scheduledFire(
  messageId: string,
  at: Date,
  outcome: Parameters<typeof settleNewsRuns>[2],
  concurrentMessage = false,
) {
  const trigger = await row()

  await openNewsRun(trigger, { id: messageId, at, kind: 'scheduled' }, at)
  const message = {
    id: messageId,
    metadata: { ...triggerMetadata(trigger), source: 'agent.resource' },
  }

  await settleNewsRuns(
    sessionId,
    concurrentMessage ? [message, { id: 'user' }] : [message],
    outcome,
  )
}

describe.skipIf(!process.env.TEST_MONGODB_URI)('automation savings trial', () => {
  let previousSecret: string | undefined

  beforeAll(async () => {
    await connectDb()
    previousSecret = config.auth.jwtSecret
    config.auth.jwtSecret = 'local-fixture'
    const at = new Date()

    await users().insertOne({
      _id: member,
      email: `${owner.userId}@example.invalid`,
      name: 'Fixture',
    } as never)
    await teams().insertOne({
      _id: team,
      name: 'Team',
      avatarUrl: '',
      ownerID: member,
      contactEmails: [],
      members: [member, stranger].map((userId) => ({ userId, role: 'MEMBER', joinedAt: at })),
      createdAt: at,
      updatedAt: at,
    } as never)
    await agentConversations().insertOne({
      ...owner,
      sessionId,
      title: 'Private',
      firstMessage: '',
      messageCount: 0,
      metadata: { source: 'app' },
      generalAccess: 'none',
      createdAt: at,
      lastActiveAt: at,
    } as never)
    await agentTriggers().insertOne({
      ...owner,
      _id: id,
      name: 'Daily',
      triggerType: 'cron',
      cronExpression: '0 9 * * *',
      messageTemplate: 'Check the order',
      enabled: true,
      targetSessionId: sessionId,
      configRevision: 1,
      notifyMode: 'news',
      createdAt: at,
      updatedAt: at,
    })
    expect((await newTask()).snapshot.items).toHaveLength(1)
  })

  afterAll(async () => {
    config.auth.jwtSecret = previousSecret
    await agentTriggers().deleteOne({ _id: id })
    await agentConversations().deleteOne({ sessionId })
    await teams().deleteOne({ _id: team })
    await users().deleteOne({ _id: member })
    await eraseTeamPersonalTasks(owner.teamId)
    await closeDb()
  })

  test('previews actual news outcomes without ever activating the check', async () => {
    const began = await Promise.all([start(), start()])

    expect(began.map(({ status }) => status).toSorted((a, b) => a - b)).toEqual([201, 409])
    expect((await app(owner.userId, true).request(trialPath)).status).toBe(403)
    expect((await app(stranger.toHexString()).request(trialPath)).status).toBe(404)
    const startedAt = (await row()).savingsTrial!.startedAt.getTime()
    const slot = (sequence: number) => new Date(startedAt + sequence * 10)
    const quiet = { ranToEnd: true, noNews: 'Private reason' }
    const news = { ranToEnd: true }

    await scheduledFire('base', slot(1), quiet)
    await scheduledFire('skip', slot(2), quiet)
    await scheduledFire('duplicate', slot(2), news)
    const before = (await services().tasks.snapshot(scope)).items[0]!

    await services().tasks.apply(scope, {
      kind: 'item.complete',
      id: taskId,
      baseRev: before.rev,
      opId: opId(),
    })
    await scheduledFire('new', slot(3), news)
    await scheduledFire('failed', slot(4), { failed: true })
    await scheduledFire('merged', slot(5), news, true)
    await scheduledFire('older', slot(4), news)

    const view = await readTrial()

    expect(view.trial).toMatchObject({
      comparable: 2,
      avoidable: 1,
      excluded: 3,
      matchedNews: 1,
      readyToReview: true,
    })
    expect(JSON.stringify(view)).not.toContain('Private reason')
    expect(JSON.stringify(await getTrigger(id.toHexString(), owner))).not.toContain(taskId)
    expect((await row()).scheduledGate).toBeUndefined()

    await scheduledFire('miss', slot(6), news)
    const missed = await readTrial()

    expect(missed.trial).toMatchObject({ missed: 1, readyToReview: false })
    await agentConversations().updateOne({ sessionId }, { $set: { generalAccess: 'view' } })
    const shared = await readTrial()

    expect(shared.trial.state).toBe('stopped')
    expect(shared.trial.taskId).toBeUndefined()
    await scheduledFire('no-access', slot(7), news)
    expect((await row()).savingsTrial?.paused).toBe(true)

    expect((await discard(randomUUID())).status).toBe(409)
    expect((await discard(view.trial.id)).status).toBe(200)
    expect((await row()).savingsTrial).toBeUndefined()
    expect((await row()).enabled).toBe(true)
  })

  test('a trial needs an open task and stops for good when the automation is paused or edited', async () => {
    const other = randomUUID()
    const startWith = (task: string) =>
      app().request(trialPath, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ taskId: task, consent: true }),
      })

    await agentConversations().updateOne({ sessionId }, { $set: { generalAccess: 'none' } })
    expect((await startWith(randomUUID())).status).toBe(409)
    // Finished in the test above: it could never go from open to done again by itself.
    expect((await startWith(taskId)).status).toBe(409)
    expect((await row()).savingsTrial).toBeUndefined()

    await services().tasks.apply(scope, {
      kind: 'item.create',
      id: other,
      opId: opId(),
      fields: { title: 'Open task', due: null, listId: 'inbox', priority: 'none' },
    })
    expect((await startWith(other)).status).toBe(201)

    await updateTrigger(id.toHexString(), owner, { enabled: false })
    expect((await readTrial()).trial.state).toBe('stopped')
    await updateTrigger(id.toHexString(), owner, { enabled: true })
    const resumed = await readTrial()

    expect(resumed.trial.state).toBe('stopped')
    expect(resumed.trial.taskId).toBeUndefined()
    await scheduledFire('after-resume', new Date(Date.now() + 1000), { ranToEnd: true })
    expect((await row()).savingsTrial?.runs).toEqual([])

    expect((await discard(resumed.trial.id)).status).toBe(200)
    expect((await startWith(other)).status).toBe(201)
  })

  test('no other read carries the trial: list, detail, history or the edit answer', async () => {
    const { savingsTrial } = await row()
    const answers = JSON.stringify([
      await listTriggers(owner),
      await getTrigger(id.toHexString(), owner),
      await updateTrigger(id.toHexString(), owner, { name: 'Renamed' }),
      await readTriggerHistory(owner, id.toHexString()),
    ])

    expect(savingsTrial).toBeDefined()
    expect(answers).toContain('Renamed')
    expect(answers).not.toContain('savingsTrial')
    expect(answers).not.toContain(savingsTrial!.taskId)
  })
})
