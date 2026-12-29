import { randomUUID } from 'node:crypto'

import { beforeAll, afterAll, test, expect, describe } from 'bun:test'
import { ObjectId } from 'mongodb'

import { config } from '@/config'
import { agentConversations } from '@/lib/agent/db/shared'
import { connectDb, closeDb, db } from '@/lib/db'
import { settings, digest } from '../../memory-control/settings'
import { entries } from '../../notebooks/store'
import { projects } from '../../projects/store'
import { briefPreferences } from '../brief-store'
import { councils } from '../council/store'
import { directors, ensureDirector } from '../director-store'
import { listDirectorLessons, editDirectorLesson, removeDirectorLesson } from '../director-lessons'
import { lessonRules } from '../director-lessons-policy'
import { BERGA_SOURCE } from '../marker'

import { readJournal, updateJournal } from './journal'
import { activeLessons } from './learn'
import { decisionChange, validWatch, watchDue } from './policy'
import { checkDecisionWatches } from './watch'

import type { DecisionChange } from './policy'

const owner = new ObjectId()
const team = new ObjectId()
const scope = { userId: owner.toHexString(), teamId: team.toHexString() }
const actor = { ...scope, role: 'ADMINISTRATOR' as const }
const originSessionId = randomUUID()
const now = new Date('2031-01-20T14:00:00Z')
const soon = new Date(now.getTime() + 60000)
const later = new Date(now.getTime() + 3600000)
const projectId = randomUUID()
const record = {
  action: 'record',
  choice: { decision: '10% off', expected: 'Sell ten' },
  confirmed: true,
} as const
const watch = {
  action: 'watch',
  confirmed: true,
  minutes: 60,
  condition: { kind: 'date', at: soon.toISOString() },
  until: later.toISOString(),
} as const

async function setup() {
  const id = randomUUID()

  await councils().insertOne({
    _id: id,
    ...scope,
    originSessionId,
    decisionId: id,
    sequence: 1,
    previous: [],
    participantBotIds: [],
    current: {
      version: 1,
      mode: 'standard',
      status: 'completed',
      draft: { question: 'Price?', options: ['Keep', 'Lower'], facts: [], constraints: [] },
      participants: [],
      routeId: 'fixture',
      createdAt: now,
      statusSince: now,
      deadlineAt: later,
      attempts: [],
      opinions: {},
      result: {
        recommendation: 'Keep price',
        decisiveFact: 'Margin',
        objection: 'Demand',
        changeCondition: 'Stock',
      },
      interruptionUnconfirmed: false,
    },
  })

  return id
}

function change(id: string, sequence: number, command: DecisionChange['change'], at = now) {
  return updateJournal(
    actor,
    id,
    decisionChange.parse({ version: 1, sequence, change: command }),
    at,
  )
}

test('only a new completion on the watched task counts and date reminders have an end', () => {
  const row = {
    since: now,
    until: later,
    minutes: 60,
    condition: { kind: 'task' as const, sessionId: 'work' },
  }

  expect(watchDue(row, soon, { status: 'working', at: soon })).toBe(false)
  expect(watchDue(row, soon, { status: 'ready', at: now })).toBe(false)
  expect(watchDue(row, soon, { status: 'ready', at: soon })).toBe(true)
  expect(watchDue(row, later, { status: 'done', at: soon })).toBe(false)
  expect(validWatch(watch, now)).toBe(true)
  expect(validWatch({ ...watch, until: soon.toISOString() }, now)).toBe(false)
  expect(
    decisionChange.safeParse({ version: 1, sequence: 0, change: { ...record, confirmed: false } })
      .success,
  ).toBe(false)
})

describe.skipIf(!process.env.TEST_MONGODB_URI)('private decisions in Berga', () => {
  const enabled = config.mexericaBergaAutopilot.directorEnabled

  beforeAll(async () => {
    await connectDb()
    Object.assign(config.mexericaBergaAutopilot, { directorEnabled: true })
    await db()
      .collection('teams')
      .insertOne({
        _id: team,
        ownerID: owner,
        name: 'Fixture',
        createdAt: now,
        members: [{ userId: owner, role: actor.role }],
      })
    await db().collection('users').insertOne({ _id: owner, signupSource: 'email' })
    await agentConversations().insertOne({
      ...scope,
      sessionId: originSessionId,
      title: 'Berga',
      firstMessage: 'Private',
      messageCount: 1,
      lastActiveAt: now,
      createdAt: now,
      metadata: { source: BERGA_SOURCE },
      generalAccess: 'none',
    })
    await ensureDirector(scope, now)
    await briefPreferences().insertOne({
      ...scope,
      quietStart: 0,
      quietEnd: 0,
      focus: false,
      updatedAt: now,
    })
    await projects().insertOne({
      _id: projectId,
      teamId: scope.teamId,
      name: 'Garden',
      folder: 'Garden',
      repos: [],
      instructions: '',
      visibility: 'private',
      memberIds: [],
      createdBy: scope.userId,
      revision: 1,
      createdAt: now,
      updatedAt: now,
    })
  })
  afterAll(async () => {
    Object.assign(config.mexericaBergaAutopilot, { directorEnabled: enabled })
    await Promise.all([
      councils().deleteMany(scope),
      agentConversations().deleteMany(scope),
      directors().deleteMany(scope),
      briefPreferences().deleteMany(scope),
      settings().deleteMany(scope),
      projects().deleteOne({ _id: projectId }),
      entries().deleteMany({ teamId: scope.teamId }),
      db().collection('teams').deleteOne({ _id: team }),
      db().collection('users').deleteOne({ _id: owner }),
    ])
    await closeDb()
  })
  test('keeps the human choice separate, serializes device edits, guards a notebook publication', async () => {
    const id = await setup()
    const race = await Promise.allSettled([change(id, 0, record), change(id, 0, record)])

    expect(race.filter((r) => r.status === 'fulfilled')).toHaveLength(1)
    expect((await readJournal(scope, id)).history[0]).toMatchObject({
      recommendation: 'Keep price',
      decision: '10% off',
    })
    await expect(readJournal({ ...scope, userId: randomUUID() }, id)).rejects.toThrow()
    const publish = {
      action: 'publish',
      projectId,
      revision: 1,
      text: 'Trial for one week',
      confirmed: true,
    } as const

    await expect(change(id, 1, { ...publish, revision: 2 })).rejects.toThrow()
    const saved = await change(id, 1, publish)

    expect(saved.publication?.text).toBe(publish.text)
    const note = await entries().findOne({ teamId: scope.teamId, projectId })

    expect(note?.text).toBe(publish.text)
    expect(JSON.stringify(note)).not.toContain(originSessionId)
    await expect(change(id, 2, { ...publish, noteVersion: 2 })).rejects.toThrow()
    const edited = await change(id, 2, { ...publish, noteVersion: 1, text: 'Trial for two weeks' })

    expect(edited.publication?.version).toBe(2)
    expect(edited.publication?.managedByProject).toBe(false)
    await entries().updateOne(
      { teamId: scope.teamId, projectId },
      { $set: { decision: { subject: 'Trial', conditions: [] } }, $inc: { version: 1 } },
    )
    expect((await readJournal(scope, id)).publication?.managedByProject).toBe(true)
    await expect(change(id, 3, { ...publish, noteVersion: 3 })).rejects.toThrow()
    expect(await entries().countDocuments({ teamId: scope.teamId, projectId })).toBe(1)
    expect((await change(id, 3, { action: 'clear', confirmed: true })).history).toHaveLength(0)
  }, 45000)
  test('holds reminders in focus and turns two wakes into a single dismissible notice', async () => {
    const id = await setup()

    await change(id, 0, record)
    await change(id, 1, watch)
    await briefPreferences().updateOne(scope, { $set: { focus: true } })
    await checkDecisionWatches(scope, soon)
    expect((await readJournal(scope, id, soon)).watch?.state).toBe('paused')
    await briefPreferences().updateOne(scope, { $set: { focus: false } })
    await Promise.all([checkDecisionWatches(scope, soon), checkDecisionWatches(scope, soon)])
    const ready = await readJournal(scope, id, soon)

    expect(ready.watch?.state).toBe('ready')
    expect(ready.sequence).toBe(3)
    await change(id, 3, { action: 'dismiss' }, soon)
    await checkDecisionWatches(scope, soon)
    expect((await readJournal(scope, id, soon)).watch).toBeUndefined()
  }, 45000)
  test('limits a lesson to the approved project, pauses it with memory and retires old evidence', async () => {
    const id = await setup()

    await change(id, 0, record)
    const learn = {
      action: 'learn',
      confirmed: true,
      words: 'Sell ten',
      meaning: 'Compare equivalent weeks before promotions',
      observed: 'Twelve sold',
      factors: 'Holiday and campaign',
      target: { projectId, revision: 1 },
    } as const

    await change(id, 1, learn)
    const lessons = (await directors().findOne(scope))?.lessons ?? []

    expect((await listDirectorLessons(scope, now, 'chat')).lessons).toHaveLength(0)
    expect((await listDirectorLessons(scope, now, 'window')).lessons).toHaveLength(1)
    const allowed = await activeLessons(scope, lessons)

    expect(allowed[0]?.confounded).toBe(true)
    expect(lessonRules(allowed, { sessionId: 'a', projectId })).toHaveLength(1)
    expect(lessonRules(allowed, { sessionId: 'b', projectId: 'other' })).toHaveLength(0)
    const key = { _id: digest(scope.userId, scope.teamId) }

    await settings().updateOne(key, { $set: { paused: true } })
    expect(await activeLessons(scope, lessons)).toHaveLength(0)
    await expect(change(id, 2, learn)).rejects.toThrow()
    await settings().updateOne(key, { $set: { paused: false } })
    const next = await change(id, 2, record, soon)

    expect(next.history).toHaveLength(2)
    const saved = lessons[0]!
    const expected = saved.updatedAt.toISOString()
    const changed = await editDirectorLesson(
      scope,
      saved.id,
      { words: 'Demand in spring' },
      'window',
      soon,
      expected,
    )

    await expect(
      editDirectorLesson(scope, saved.id, { words: 'Stale edit' }, 'window', later, expected),
    ).rejects.toThrow()
    await expect(removeDirectorLesson(scope, saved.id, 'window', later, expected)).rejects.toThrow()
    await removeDirectorLesson(scope, saved.id, 'window', later, changed.lesson.updatedAt)
    expect((await listDirectorLessons(scope)).lessons).toHaveLength(0)
    expect(await activeLessons(scope, lessons)).toHaveLength(0)
  }, 45000)
})
