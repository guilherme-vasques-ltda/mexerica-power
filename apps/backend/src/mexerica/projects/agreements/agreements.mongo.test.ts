import { randomUUID } from 'node:crypto'

import { afterAll, beforeAll, describe, expect, test } from 'bun:test'
import { ObjectId } from 'mongodb'

import { config } from '@/config'
import { closeDb, connectDb } from '@/lib/db'
import { entries } from '@/mexerica/notebooks/store'

import { deliverableVersions } from '../deliverables/history'
import { createDeliverable } from '../deliverables/service'
import { deliverables, mongoDeliverableStore } from '../deliverables/store'
import { changeNote, createNote } from '../notes'
import { mongoProjectStore, projects } from '../store'

import { deadlineAlerts } from './alerts'
import { readDeadlineCheck, saveDeadlineCheck } from './service'
import { mongoDecisions, recentDeadlineChecks } from './store'

const teamId = new ObjectId().toHexString()
const userId = new ObjectId().toHexString()
const actor = { teamId, userId, role: 'EDITOR' as const }
const now = () => new Date('2027-02-04T12:00:00Z')
const confirmation = 'Deadline: 2027-02-05T18:00:00-03:00'
const deps = {
  now,
  decisions: mongoDecisions,
  projects: mongoProjectStore,
  store: mongoDeliverableStore,
}

describe.skipIf(!process.env.TEST_MONGODB_URI)('approved draft checks in Mongo', () => {
  beforeAll(async () => {
    if (config.mongoUri !== process.env.TEST_MONGODB_URI || !/test/i.test(config.mongoDb))
      throw new Error('Use an isolated test database')
    await connectDb()
  })

  afterAll(async () => {
    await Promise.all([
      entries().deleteMany({ teamId }),
      deliverableVersions().deleteMany({ teamId }),
      deliverables().deleteMany({ teamId }),
      projects().deleteMany({ teamId }),
    ])
    await closeDb()
  })

  test('persists one reviewed pairing and cannot read a forgotten decision', async () => {
    const projectId = randomUUID()

    await deps.projects.insert({
      _id: projectId,
      teamId,
      createdBy: userId,
      name: 'Holiday sales',
      folder: projectId,
      repos: [],
      instructions: '',
      memberIds: [],
      visibility: 'private',
      revision: 1,
      createdAt: now(),
      updatedAt: now(),
    })
    const note = await createNote(deps.projects, actor, projectId, {
      kind: 'decision',
      text: confirmation,
    })
    const versionRefs = await Promise.all(
      ['Website draft', 'Email draft'].map((title) =>
        createDeliverable(
          deps,
          actor,
          projectId,
          {
            kind: 'file',
            title,
            content: confirmation,
            folder: '',
            status: 'todo',
          },
          { botId: randomUUID(), sessionId: randomUUID() },
        ),
      ),
    )
    const options = {
      expectedId: null,
      decisionVersion: note.version,
      deliverables: [
        { id: versionRefs[0]!.id, revision: 1 },
        { id: versionRefs[1]!.id, revision: 1 },
      ] as [{ id: string; revision: number }, { id: string; revision: number }],
    }
    const racing = await Promise.allSettled([
      saveDeadlineCheck(deps, actor, projectId, note.id, options),
      saveDeadlineCheck(deps, actor, projectId, note.id, options),
    ])

    expect(racing.map((attempt) => attempt.status).toSorted((a, b) => a.localeCompare(b))).toEqual([
      'fulfilled',
      'rejected',
    ])
    expect(await readDeadlineCheck(deps, actor, projectId, note.id)).toMatchObject({
      status: 'verified',
      approvedBy: userId,
    })
    await deliverables().updateOne(
      { _id: versionRefs[0]!.id, teamId, projectId },
      { $set: { content: 'Deadline: 2027-02-05T20:00:00-03:00' }, $inc: { revision: 1 } },
    )
    expect(await deadlineAlerts(deps, actor, recentDeadlineChecks)).toMatchObject([
      { projectId, noteId: note.id, status: 'divergent' },
    ])
    expect(await deadlineAlerts(deps, { ...actor, userId: 'other' }, recentDeadlineChecks)).toEqual(
      [],
    )
    await changeNote(deps.projects, actor, projectId, note.id, note.version, 'forget')
    await expect(readDeadlineCheck(deps, actor, projectId, note.id)).rejects.toHaveProperty(
      'status',
      404,
    )
    expect(await deadlineAlerts(deps, actor, recentDeadlineChecks)).toEqual([])
  })
})
