import { afterAll, beforeAll, describe, expect, test } from 'bun:test'
import { ObjectId } from 'mongodb'

import { closeDb, connectDb, db } from '@/lib/db'

import { DELIVERABLE_COMMENTS_TEAM_DATA } from './deliverable-comments-data'
import { DELIVERABLE_VERSIONS_TEAM_DATA } from './deliverable-versions-data'
import { eraseDueMexericaData } from './erasure'
import { NOTEBOOK_DATA } from './notebook-data'
import { DELIVERABLES_TEAM_DATA } from './project-deliverables-data'
import { PROJECTS_TEAM_DATA } from './projects-data'

const held = [
  ...NOTEBOOK_DATA,
  DELIVERABLE_COMMENTS_TEAM_DATA,
  DELIVERABLE_VERSIONS_TEAM_DATA,
  DELIVERABLES_TEAM_DATA,
]
const teamId = new ObjectId().toHexString()
const person = new ObjectId().toHexString()
const colleague = new ObjectId().toHexString()
const now = new Date('2026-12-30T12:00:00Z')
const col = (name: string) => db().collection<Record<string, unknown>>(name)
const left = (name: string, projectId: string) => col(name).countDocuments({ teamId, projectId })

describe.skipIf(!process.env.TEST_MONGODB_URI)("a deleted person's own projects", () => {
  beforeAll(async () => {
    await connectDb()
  })
  afterAll(async () => {
    for (const { collection } of [...held, PROJECTS_TEAM_DATA])
      await col(collection).deleteMany({ teamId })
    await db().collection<{ _id: string }>('account_deletion_requests').deleteOne({ _id: person })
    await db()
      .collection<{ _id: string }>('mexerica_data_erasures')
      .deleteOne({ _id: `account:${person}` })
    await closeDb()
  })

  test('take all they hold, even when the erasers of what they hold failed first', async () => {
    const own = `own-${person}`
    const open = `open-${person}`

    await col('mexerica_projects').insertMany([
      {
        _id: own as never,
        teamId,
        createdBy: person,
        visibility: 'members',
        memberIds: [colleague],
      },
      { _id: open as never, teamId, createdBy: colleague, visibility: 'team', memberIds: [] },
    ])
    for (const { collection } of held)
      for (const projectId of [own, open])
        await col(collection).insertOne({
          teamId,
          projectId,
          authorId: colleague,
          audience: 'project',
          hashes: [`${collection}:${projectId}`],
          at: now,
        })
    await db()
      .collection<{ _id: string; dueAt: Date }>('account_deletion_requests')
      .insertOne({ _id: person, dueAt: new Date(now.getTime() - 1000) })

    const down = () => Promise.reject(new Error('The database did not answer'))
    const broken = held.map((entry) => ({ ...entry, eraseAccount: down }))

    expect(
      (await eraseDueMexericaData(now, [...broken, PROJECTS_TEAM_DATA])).failed,
    ).toBeGreaterThan(0)
    expect(await col('mexerica_projects').countDocuments({ teamId })).toBe(1)
    for (const { collection } of held) {
      expect([collection, await left(collection, own)]).toEqual([collection, 0])
      expect([collection, await left(collection, open)]).toEqual([collection, 1])
    }
  })
})
