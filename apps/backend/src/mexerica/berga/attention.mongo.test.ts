// What waits on the person because it failed or was paused, against a real MongoDB.
// Runs when TEST_MONGODB_URI is set, with MONGODB_URI pointing at the same server.
import { randomUUID } from 'node:crypto'

import { afterAll, beforeAll, beforeEach, describe, expect, test } from 'bun:test'
import { Hono } from 'hono'
import { ObjectId } from 'mongodb'

import { agentConversations } from '@/lib/agent/db/shared'
import { agentTriggers } from '@/lib/agent/trigger-db'
import { closeDb, connectDb } from '@/lib/db'
import { errorHandler } from '@/lib/errors'

import { listBergaAttention } from './attention'
import { bergaRequests } from './dispatch-store'
import { createBergaRoutes } from './routes'

import type { BergaRequestDoc, StoredStep } from './dispatch-store'
import type { TeamAuthVariables } from '@/middleware/auth'

const team = new ObjectId().toHexString()
const owner = new ObjectId().toHexString()
const stranger = new ObjectId().toHexString()
const scope = { teamId: team, userId: owner }
const now = new Date()
const minutesAgo = (minutes: number) => new Date(now.getTime() - minutes * 60_000)

const task = (title: string, extra: Record<string, unknown> = {}) => ({
  ...scope,
  sessionId: randomUUID(),
  title,
  firstMessage: '',
  messageCount: 1,
  createdAt: now,
  lastActiveAt: now,
  parentSessionId: 'bot-1',
  ...extra,
})
const report = (status: string, summary: string, at: Date) => ({
  taskReport: { id: randomUUID(), status, summary, at },
})
const step = (index: number, extra: Partial<StoredStep> = {}): StoredStep => ({
  index,
  botId: 'bot-1',
  title: `Step ${String(index)}`,
  prompt: 'p',
  dependsOn: [],
  key: `berga:k${String(index)}`,
  sessionId: randomUUID(),
  status: 'failed',
  prepared: true,
  ...extra,
})
const request = (steps: StoredStep[], extra: Partial<BergaRequestDoc> = {}): BergaRequestDoc => ({
  _id: randomUUID(),
  ...scope,
  originSessionId: 'origin',
  turnKey: 'k',
  stepsHash: 'h',
  locale: 'pt-BR',
  title: 'Request',
  status: 'failed',
  steps,
  createdAt: minutesAgo(30),
  updatedAt: minutesAgo(10),
  deadlineAt: now,
  ...extra,
})
const trigger = (name: string, extra: Record<string, unknown> = {}) => ({
  ...scope,
  name,
  triggerType: 'cron' as const,
  cronExpression: '0 8 * * *',
  messageTemplate: 'run',
  enabled: false,
  executionAuthorizationStatus: 'invalid' as const,
  executionAuthorizationError: 'The connection it uses was removed.',
  executionAuthorizationCheckedAt: minutesAgo(5),
  targetSessionId: 'bot-chat',
  configRevision: 3,
  createdAt: minutesAgo(1000),
  updatedAt: minutesAgo(5),
  ...extra,
})

function appFor() {
  const app = new Hono<{ Variables: TeamAuthVariables }>()

  app.onError(errorHandler)
  app.use('*', async (c, next) => {
    c.set('sessionId', 'human')
    c.set('userId', owner)
    c.set('teamId', team)
    await next()
  })
  app.route('/berga', createBergaRoutes())

  return app
}

async function clean() {
  const who = { userId: { $in: [owner, stranger] } }

  await Promise.all([
    agentConversations().deleteMany(who),
    agentTriggers().deleteMany(who),
    bergaRequests().deleteMany(who),
  ])
}

describe.skipIf(!process.env.TEST_MONGODB_URI)('BERGA attention', () => {
  beforeAll(connectDb)
  afterAll(async () => {
    await clean()
    await closeDb()
  })
  beforeEach(clean)

  test('a Task that failed and a routine the server paused are listed, newest first, with where to open them', async () => {
    const failed = {
      ...task('Conferir contrato'),
      ...report('failed', 'The mailbox refused the login.', minutesAgo(20)),
    }
    const live = task('Agenda', report('done', 'Booked.', minutesAgo(15)))

    await agentConversations().insertMany([failed, live])
    await agentTriggers().insertOne(trigger('Resumo diário'))
    const items = await listBergaAttention(scope)

    expect(items.map((item) => [item.kind, item.title, item.sessionId])).toEqual([
      ['routine_paused', 'Resumo diário', 'bot-chat'],
      ['task_failed', 'Conferir contrato', failed.sessionId],
    ])
    expect(items[0]).toMatchObject({
      detail: 'The connection it uses was removed.',
      key: expect.stringMatching(/^routine:[a-f0-9]{24}:3$/u),
    })
    expect(items[1]).toMatchObject({
      detail: 'The mailbox refused the login.',
      key: `task:${failed.sessionId}:${failed.taskReport.id}`,
    })
  })

  test('a BERGA step that closed as failed is listed once, with its reason code, and not again as a loose Task', async () => {
    const stalled = task('Etapa parada', report('failed', 'Old report.', minutesAgo(12)))
    const doc = request([
      step(0, {
        sessionId: stalled.sessionId,
        reason:
          'The Task stopped twice without reporting a result, even after one automatic retry.',
        reasonCode: 'stalled_after_retry',
        finishedAt: minutesAgo(11),
      }),
      step(1, { status: 'done' }),
      step(2, { status: 'failed', prepared: false }),
    ])

    await agentConversations().insertOne(stalled)
    await bergaRequests().insertOne(doc)
    const items = await listBergaAttention(scope)

    expect(items).toHaveLength(1)
    expect(items[0]).toMatchObject({
      key: `step:${doc._id}:0`,
      kind: 'task_failed',
      title: 'Step 0',
      reasonCode: 'stalled_after_retry',
      sessionId: stalled.sessionId,
    })
  })

  test('when one step blocks and another finishes at the same time, the block is listed first and the finished one is not', async () => {
    const blockedTask = task('Travaram o envio', report('blocked', 'Falta acesso.', minutesAgo(5)))
    const doneTask = task('Concluída', report('done', 'Pronto.', minutesAgo(5)))
    const at = minutesAgo(5)
    const doc = request([
      step(0, {
        sessionId: doneTask.sessionId,
        status: 'done',
        summary: 'Pronto.',
        outcome: {
          kind: 'done',
          summary: 'Pronto.',
          evidence: 'Conferido.',
          remaining: '',
          reportId: 'done-report',
          at,
        },
        finishedAt: at,
      }),
      step(1, {
        sessionId: blockedTask.sessionId,
        status: 'blocked',
        summary: 'Falta acesso.',
        outcome: {
          kind: 'incomplete',
          summary: 'Falta acesso.',
          evidence: 'Checou a pasta.',
          remaining: 'Liberar a pasta.',
          reportId: 'blocked-report',
          at,
        },
        finishedAt: at,
      }),
    ])

    await agentConversations().insertMany([doneTask, blockedTask])
    await bergaRequests().insertOne(doc)
    const items = await listBergaAttention(scope)

    expect(items).toHaveLength(1)
    expect(items[0]).toMatchObject({
      key: `step:${doc._id}:1`,
      kind: 'step_blocked',
      title: 'Step 1',
      detail: 'Falta acesso.',
      sessionId: blockedTask.sessionId,
    })
  })

  test('a step that later succeeds, an archived Task and a resumed routine leave the list', async () => {
    const archived = task('Arquivada', {
      ...report('failed', 'x', minutesAgo(3)),
      archivedAt: now,
    })
    const recovered = request([step(0, { status: 'failed' })])
    const resumed = trigger('Voltou', { enabled: true })
    const archivedStep = task('Etapa arquivada', { archivedAt: now })

    await agentConversations().insertMany([archived, archivedStep])
    await agentTriggers().insertOne(resumed)
    await bergaRequests().insertMany([
      recovered,
      request([step(0, { sessionId: archivedStep.sessionId })]),
    ])
    expect(await listBergaAttention(scope)).toHaveLength(1)
    await bergaRequests().updateOne({ _id: recovered._id }, { $set: { 'steps.0.status': 'done' } })
    expect(await listBergaAttention(scope)).toEqual([])
  })

  test('a routine the person paused themselves, an old failure and what is not theirs are not listed', async () => {
    await agentTriggers().insertMany([
      trigger('Pausada à mão', { executionAuthorizationStatus: 'valid' }),
      trigger('De outra pessoa', { userId: stranger }),
      trigger('De outro time', { teamId: new ObjectId().toHexString() }),
    ])
    await agentConversations().insertMany([
      task('Antiga', report('failed', 'x', new Date(now.getTime() - 8 * 24 * 60 * 60_000))),
      task('Do outro', { ...report('failed', 'x', minutesAgo(5)), userId: stranger }),
      task('Um Bot', { ...report('failed', 'x', minutesAgo(5)), avatar: '05-rembrandt' }),
      (({ parentSessionId: _, ...loose }) => loose)(
        task('Sem pai', report('failed', 'x', minutesAgo(5))),
      ),
    ])
    await bergaRequests().insertMany([
      request([step(0)], { updatedAt: new Date(now.getTime() - 8 * 24 * 60 * 60_000) }),
      request([step(0)], { userId: stranger }),
    ])
    expect(await listBergaAttention(scope)).toEqual([])
  })

  test('the route answers the member’s own list and nothing from anyone else', async () => {
    await agentTriggers().insertMany([trigger('Minha'), trigger('Dela', { userId: stranger })])
    const response = await appFor().request('/berga/attention')

    expect(response.status).toBe(200)
    const body = (await response.json()) as { items: { title: string }[] }

    expect(body.items.map((item) => item.title)).toEqual(['Minha'])
  })
})
