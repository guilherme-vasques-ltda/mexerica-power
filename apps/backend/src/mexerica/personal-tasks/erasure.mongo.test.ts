import { readFileSync } from 'node:fs'

import { afterAll, beforeAll, describe, expect, test } from 'bun:test'
import { strFromU8, unzipSync } from 'fflate'

import { config } from '@/config'
import { closeDb, connectDb, db } from '@/lib/db'
import { createTeamForUser } from '@/lib/identity'
import { teams, users } from '@/lib/identity/shared'
import { exportTeam } from '@/lib/team-migration/export'
import { eraseDueMexericaData } from '@/mexerica/team-data/erasure'
import { ago, col, ids, NOW, seedTeam, seedUser } from '@/mexerica/team-data/origin/fixtures'
import { MEXERICA_TEAM_DATA } from '@/mexerica/team-data/registry'

import { createPersonalTasksService, mongoPersonalTasks, setupPersonalTasksIndexes } from './store'

import type { Operation } from './model'
import type { Owner } from './store'
import type { ObjectId } from 'mongodb'

const collection = 'mexerica_personal_tasks_v1'
const scope = (team: ObjectId, user: ObjectId, server = 'synthetic-server'): Owner => ({
  teamId: team.toHexString(),
  userId: user.toHexString(),
  server,
})
const command = (title = 'Synthetic title') =>
  ({
    kind: 'item.create',
    id: crypto.randomUUID(),
    opId: `${String(Date.now())}-${crypto.randomUUID()}`,
    fields: { title, notes: `${title} notes`, listId: 'inbox', priority: 'normal', due: null },
  }) satisfies Operation
const service = createPersonalTasksService(mongoPersonalTasks, 'synthetic-key')
const seedPerson = () => seedUser(`${ids().hex}@example.test`)
const entries = () => MEXERICA_TEAM_DATA.filter((entry) => entry.collection === collection)
const hasMongo = Boolean(
  process.env.TEST_MONGODB_URI && process.env.TEST_MONGODB_URI === config.mongoUri,
)

function pauseWrite(owner: Owner) {
  const waiting = Promise.withResolvers<undefined>()
  const release = Promise.withResolvers<undefined>()
  const paused = createPersonalTasksService(
    {
      ...mongoPersonalTasks,
      async commit(...args) {
        waiting.resolve(undefined)
        await release.promise

        return mongoPersonalTasks.commit(...args)
      },
    },
    'synthetic-key',
  )
  const result = paused.apply(owner, command()).then(
    () => null,
    (error: unknown) => error,
  )

  return { waiting: waiting.promise, release: () => release.resolve(undefined), result }
}

describe.skipIf(!hasMongo)('personal tasks erasure', () => {
  const savedDb = config.mongoDb
  const testDb = `nuphos_test_personal_tasks_${ids().hex}`

  beforeAll(async () => {
    await closeDb()
    Object.assign(config, { mongoDb: testDb })
    await connectDb()
    await setupPersonalTasksIndexes()
  })
  afterAll(async () => {
    if (db().databaseName === testDb) await db().dropDatabase()
    await closeDb()
    Object.assign(config, { mongoDb: savedDb })
  })

  test('erases every private list in the team but leaves those people’s other teams alone', async () => {
    const user = await seedPerson()
    const other = await seedPerson()
    const newcomer = await seedPerson()
    const team = await seedTeam(user, undefined, [other, newcomer])
    const otherTeam = await seedTeam(user)
    const existing = scope(team, user)
    const oldServer = scope(team, other, 'old-synthetic-server')
    const newList = scope(team, newcomer)
    const keep = scope(otherTeam, user)

    await service.apply(existing, command())
    await service.apply(oldServer, command())
    await service.apply(keep, command('Retained team title'))
    const writes = [pauseWrite(existing), pauseWrite(newList)]

    try {
      await Promise.all(writes.map(({ waiting }) => waiting))
      await teams().updateOne({ _id: team }, { $set: { deletedAt: ago(40) } })
      expect(await eraseDueMexericaData(NOW, entries())).toEqual({
        teams: 1,
        accounts: 0,
        failed: 0,
      })
    } finally {
      writes.forEach(({ release }) => release())
    }
    for (const write of writes) expect(await write.result).toMatchObject({ code: 'not_found' })
    for (const owner of [existing, oldServer, newList])
      expect(await service.snapshot(owner)).toEqual({ revision: 0, lists: [], items: [] })
    expect(await col(collection).countDocuments({ teamId: team })).toBe(0)
    expect((await service.snapshot(keep)).items[0]?.title).toBe('Retained team title')
  })

  test('erases an account across teams even while its identity still exists', async () => {
    const user = await seedPerson()
    const other = await seedPerson()
    const team = await seedTeam(other, undefined, [user])
    const otherTeam = await seedTeam(other, undefined, [user])
    const existing = scope(team, user)
    const oldServer = scope(otherTeam, user, 'old-synthetic-server')
    const newList = scope(otherTeam, user)
    const keep = scope(team, other)

    await service.apply(existing, command())
    await service.apply(oldServer, command())
    await service.apply(keep, command('Retained account title'))
    const writes = [pauseWrite(existing), pauseWrite(newList)]

    try {
      await Promise.all(writes.map(({ waiting }) => waiting))
      await col('account_deletion_requests').insertOne({
        _id: user.toHexString() as never,
        dueAt: ago(1),
      })
      expect((await eraseDueMexericaData(NOW, entries())).accounts).toBe(1)
      expect(await users().countDocuments({ _id: user })).toBe(1)
    } finally {
      writes.forEach(({ release }) => release())
    }
    for (const write of writes) expect(await write.result).toMatchObject({ code: 'not_found' })
    await users().deleteOne({ _id: user })
    await expect(service.apply(existing, command())).rejects.toMatchObject({ code: 'not_found' })
    for (const owner of [existing, oldServer, newList])
      expect(await service.snapshot(owner)).toEqual({ revision: 0, lists: [], items: [] })
    expect((await service.snapshot(keep)).items[0]?.title).toBe('Retained account title')
    expect(await col(collection).countDocuments({ userId: user })).toBe(0)
  })

  test('the team ZIP does not contain tasks, notes or a checklist entry', async () => {
    const user = await seedPerson()
    const { id } = await createTeamForUser(user.toHexString(), 'Synthetic export')
    const title = `PRIVATE-TASK-${crypto.randomUUID()}`

    await service.apply(
      { server: 'synthetic-server', teamId: id, userId: user.toHexString() },
      command(title),
    )
    expect(entries()).toEqual([expect.objectContaining({ collection, exported: false })])
    expect(entries()[0]?.reconnect).toBeUndefined()
    const exported = await exportTeam(id)

    try {
      const files = unzipSync(readFileSync(exported.path))
      const text = Object.values(files)
        .map((file) => strFromU8(file))
        .join('\n')

      expect(text).not.toContain(title)
      expect(text).not.toContain(collection)
      expect(Object.keys(files)).not.toContain(`${collection}.json`)
    } finally {
      exported.dispose()
    }
  })
})
