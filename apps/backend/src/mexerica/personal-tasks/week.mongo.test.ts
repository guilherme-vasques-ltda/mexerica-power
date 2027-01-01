// Modified by Guilherme Vasques Ltda for Mexerica. See NOTICE.
import { afterAll, beforeAll, describe, expect, test } from 'bun:test'
import { Hono } from 'hono'
import { ObjectId } from 'mongodb'

import { config } from '@/config'
import { closeDb, connectDb, db } from '@/lib/db'
import { errorHandler } from '@/lib/errors'
import { createUserSession, userSessions } from '@/lib/identity/sessions'
import { teams, users } from '@/lib/identity/shared'
import { teamsRoutes } from '@/routes/teams'

import { createPersonalTasksService, eraseTeamPersonalTasks, mongoPersonalTasks } from './store'

const hasMongo = Boolean(
  process.env.TEST_MONGODB_URI && process.env.TEST_MONGODB_URI === config.mongoUri,
)
const [first, second, outsider] = [new ObjectId(), new ObjectId(), new ObjectId()]
const [team, otherTeam] = [new ObjectId(), new ObjectId()]
const people = [first, second, outsider]

describe.skipIf(!hasMongo)('the week of a plan with real sessions and MongoDB', () => {
  const app = new Hono()
  const tokens = new Map<ObjectId, string>()
  const service = createPersonalTasksService(mongoPersonalTasks, config.auth.jwtSecret ?? '')
  const owner = {
    server: config.auth.publicBaseUrl,
    teamId: team.toHexString(),
    userId: first.toHexString(),
  }
  const read = (user: ObjectId, workspace: ObjectId, query = 'zone=UTC&weekStart=0') =>
    app.request(`/teams/${workspace.toHexString()}/personal-tasks/v1/week?${query}`, {
      headers: {
        Authorization: `Bearer ${tokens.get(user) ?? ''}`,
        'X-Mexerica-Expected-User': user.toHexString(),
      },
    })
  const create = () =>
    service.apply(owner, {
      kind: 'item.create',
      id: crypto.randomUUID(),
      opId: `${String(Date.now())}-${crypto.randomUUID()}`,
      fields: {
        title: 'PRIVATE-TITLE',
        listId: 'inbox',
        priority: 'none',
        due: { date: new Date().toISOString().slice(0, 10) },
      },
    })

  app.onError(errorHandler)
  app.route('/teams', teamsRoutes)

  beforeAll(async () => {
    await connectDb()
    const now = new Date()

    await users().insertMany(
      people.map((_id) => ({
        _id,
        email: `${_id.toHexString()}@example.test`,
        name: 'Sample person',
        username: _id.toHexString(),
        language: 'en',
        avatarURL: '',
        createdAt: now,
        updatedAt: now,
      })),
    )
    const member = (userId: ObjectId) => ({
      userId,
      role: 'ADMINISTRATOR' as const,
      createdAt: now,
    })

    await teams().insertMany(
      [
        { _id: team, members: [member(first), member(second)] },
        { _id: otherTeam, members: [member(first), member(outsider)] },
      ].map((entry) => ({
        ...entry,
        ownerID: first,
        name: 'Sample team',
        createdAt: now,
        updatedAt: now,
      })) as never,
    )
    for (const user of people) tokens.set(user, await createUserSession(user.toHexString()))
  })

  afterAll(async () => {
    await eraseTeamPersonalTasks(team.toHexString())
    await teams().deleteMany({ _id: { $in: [team, otherTeam] } })
    await users().deleteMany({ _id: { $in: people } })
    await userSessions().deleteMany({ userId: { $in: people.map((id) => id.toHexString()) } })
    await closeDb()
  })

  test('two writes at once are both recorded, and only their owner reads them', async () => {
    await Promise.all([create(), create()])
    const response = await read(first, team)
    const body = await response.text()

    expect(response.status).toBe(200)
    expect(JSON.parse(body)).toMatchObject({ current: 2, partial: true })
    expect((JSON.parse(body) as { entries: unknown[] }).entries).toHaveLength(2)
    expect(body).not.toContain('PRIVATE-TITLE')
    const empty = { current: 0, entries: [], exits: [], since: null }

    expect(await (await read(second, team)).json()).toMatchObject(empty)
    expect(await (await read(first, otherTeam)).json()).toMatchObject(empty)
    expect((await read(outsider, team)).status).toBeGreaterThanOrEqual(403)
    for (const query of ['', 'zone=Nowhere/Else&weekStart=0', 'zone=UTC&weekStart=7'])
      expect((await read(first, team, query)).status).toBe(400)
  })

  test('the stored log stays small and leaves with the list', async () => {
    const collection = db().collection('mexerica_personal_tasks_v1')
    const size = await collection
      .aggregate<{ log: number; document: number; rows: number }>([
        { $match: { userId: first } },
        {
          $project: {
            log: { $bsonSize: '$planLog' },
            document: { $bsonSize: '$$ROOT' },
            rows: { $size: '$planLog.changes' },
          },
        },
      ])
      .next()

    console.info('[plan log bytes]', JSON.stringify(size))
    expect(size?.rows).toBe(2)
    await eraseTeamPersonalTasks(team.toHexString())
    expect(await collection.countDocuments({ teamId: team })).toBe(0)
  })
})
