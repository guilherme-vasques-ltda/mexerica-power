import { afterAll, beforeAll, describe, expect, test } from 'bun:test'
import { Hono } from 'hono'
import { ObjectId } from 'mongodb'

import { config } from '@/config'
import { closeDb, connectDb } from '@/lib/db'
import { errorHandler } from '@/lib/errors'
import { createUserSession, userSessions } from '@/lib/identity/sessions'
import { teams, users } from '@/lib/identity/shared'
import { teamsRoutes } from '@/routes/teams'

import { createPersonalNotesService, eraseTeamPersonalNotes } from '../personal-notes/store'

import { RECEIPT_WINDOW_MS } from './model'
import { createPersonalTasksService, eraseTeamPersonalTasks, mongoPersonalTasks } from './store'

const hasMongo = Boolean(
  process.env.TEST_MONGODB_URI && process.env.TEST_MONGODB_URI === config.mongoUri,
)
const first = new ObjectId()
const second = new ObjectId()
const outsider = new ObjectId()
const team = new ObjectId()
const otherTeam = new ObjectId()
const userIds = [first, second, outsider]
const enroll = (workspace: ObjectId, account: ObjectId) =>
  `${workspace.toHexString()}:${account.toHexString()}`
const enrolled = [
  enroll(team, first),
  enroll(team, second),
  enroll(team, outsider),
  enroll(otherTeam, first),
]
const clock = Date.now
const op = () => `${String(clock())}-${crypto.randomUUID()}`

describe.skipIf(!hasMongo)('personal tasks with real sessions, membership, and MongoDB', () => {
  const app = new Hono()

  app.onError(errorHandler)
  app.route('/teams', teamsRoutes)

  beforeAll(async () => {
    await connectDb()
    const now = new Date()

    await users().insertMany(
      userIds.map((_id) => ({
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
    const member = (userId: ObjectId, role: 'ADMINISTRATOR' | 'VIEWER') => ({
      userId,
      role,
      joinedAt: now,
    })

    await teams().insertMany(
      [team, otherTeam].map((_id) => ({
        _id,
        name: 'Sample team',
        ownerID: second,
        contactEmails: [],
        avatarUrl: '',
        members: _id.equals(team)
          ? [member(first, 'VIEWER'), member(second, 'ADMINISTRATOR')]
          : [member(first, 'VIEWER')],
        createdAt: now,
        updatedAt: now,
      })),
    )
    for (const entry of enrolled) config.mexericaPersonalTasks.pilot.add(entry)
  })

  afterAll(async () => {
    await Promise.all([
      ...[team, otherTeam].map((id) => eraseTeamPersonalTasks(id.toHexString())),
      eraseTeamPersonalNotes(team.toHexString()),
      userSessions().deleteMany({ userId: { $in: userIds.map((id) => id.toHexString()) } }),
      users().deleteMany({ _id: { $in: userIds } }),
      teams().deleteMany({ _id: { $in: [team, otherTeam] } }),
    ])
    for (const entry of enrolled) config.mexericaPersonalTasks.pilot.delete(entry)
    await closeDb()
  })

  async function signIn(user: ObjectId) {
    const token = await createUserSession(user.toHexString())

    return (path: string, body?: object, workspace = team, expected = user) =>
      app.request(`/teams/${workspace.toHexString()}/personal-tasks/v1/${path}`, {
        method: body ? 'POST' : 'GET',
        headers: {
          Authorization: `Bearer ${token}`,
          'X-Mexerica-Expected-User': expected.toHexString(),
          'Content-Type': 'application/json',
        },
        body: body && JSON.stringify(body),
      })
  }

  test('preserves once-only writes, and denies scope aliases, outsiders, or session revocation', async () => {
    const [owner, admin, outside] = await Promise.all(userIds.map((user) => signIn(user)))

    if (!owner || !admin || !outside) throw new Error('Incomplete test identities')
    expect((await owner('capability')).status).toBe(200)
    expect((await outside('capability')).status).toBe(403)
    expect((await admin('snapshot', undefined, team, first)).status).toBe(404)
    const id = crypto.randomUUID()
    const create = {
      kind: 'item.create',
      opId: op(),
      id,
      fields: { title: 'Synthetic task', listId: 'inbox', priority: 'normal', due: null },
    }
    const [firstWrite, secondWrite] = await Promise.all([
      owner('apply', create),
      owner('apply', create),
    ])

    expect(firstWrite.status).toBe(200)
    expect(await firstWrite.json()).toEqual({ revision: 1 })
    expect(await secondWrite.json()).toEqual({ revision: 1 })

    await closeDb()
    await connectDb()
    expect(await (await owner('apply', create)).json()).toEqual({ revision: 1 })
    expect(await (await owner('snapshot')).json()).toMatchObject({
      items: [{ id, title: 'Synthetic task' }],
    })
    const edit = {
      kind: 'item.edit',
      opId: op(),
      id,
      baseRev: 1,
      fields: { ...create.fields, title: 'Edited synthetic task' },
    }
    const done = { kind: 'item.complete', opId: op(), id, baseRev: 1 }
    const writes = await Promise.all([owner('apply', edit), owner('apply', done)])

    expect(writes.map((result) => result.status).sort((a, b) => a - b)).toEqual([200, 409])

    const alternateServer = createPersonalTasksService(mongoPersonalTasks, 'synthetic-key')

    expect(
      await alternateServer.snapshot({
        server: 'second-synthetic-server',
        teamId: team.toHexString(),
        userId: first.toHexString(),
      }),
    ).toEqual({ revision: 0, items: [], lists: [] })
    expect(await (await owner('snapshot', undefined, otherTeam)).json()).toEqual({
      revision: 0,
      items: [],
      lists: [],
    })
    expect(await (await admin('snapshot')).json()).toEqual({ revision: 0, items: [], lists: [] })
    expect((await admin('apply', done)).status).toBe(404)
    config.mexericaPersonalTasks.pilot.delete(enroll(team, first))
    expect((await owner('snapshot')).status).toBe(404)
    config.mexericaPersonalTasks.pilot.add(enroll(team, first))
    await userSessions().deleteMany({ userId: first.toHexString() })
    expect((await owner('snapshot')).status).toBe(401)
  })

  test('time set aside is saved with its task and closes in the same write', async () => {
    const owner = await signIn(second)
    const read = async () =>
      (await (await owner('snapshot')).json()) as {
        items: { id: string; rev: number }[]
        blocks?: { id: string; status: string }[]
      }
    const id = crypto.randomUUID()
    const block = crypto.randomUUID()
    const start = { date: '2020-01-02', time: '10:00', zone: 'America/Sao_Paulo' }

    for (const command of [
      {
        kind: 'item.create',
        id,
        fields: { title: 'Synthetic plan', listId: 'inbox', priority: 'none', due: null },
      },
      { kind: 'block.create', id: block, taskId: id, start, minutes: 45 },
    ])
      expect((await owner('apply', { opId: op(), ...command })).status).toBe(200)
    const planned = await read()

    expect(planned.blocks).toMatchObject([{ id: block, status: 'open' }])
    const baseRev = planned.items.find((item) => item.id === id)?.rev

    expect((await owner('apply', { opId: op(), kind: 'item.complete', id, baseRev })).status).toBe(
      200,
    )
    expect((await read()).blocks).toMatchObject([{ id: block, status: 'done' }])
  })

  test('keeps one task per meeting step across races, reconnects, edits and deletion', async () => {
    const owner = await signIn(first)
    const admin = await signIn(second)
    const noteId = crypto.randomUUID()
    const stepId = 'a'.repeat(64)
    const anotherStep = 'b'.repeat(64)
    const path = `meeting-links/${noteId}`
    const fields = { title: 'Prepare proposal', listId: 'inbox', priority: 'none', due: null }
    const create = (id: string, step = stepId, replaceTaskId?: string) => ({
      kind: 'item.create',
      opId: op(),
      id,
      fields,
      meetingStep: { noteId, stepId: step, replaceTaskId },
    })
    const id = crypto.randomUUID()
    const notes = createPersonalNotesService(config.auth.jwtSecret ?? '')

    await notes.apply(
      {
        server: config.auth.publicBaseUrl,
        teamId: team.toHexString(),
        userId: first.toHexString(),
      },
      {
        kind: 'note.create',
        id: noteId,
        opId: op(),
        fields: { title: 'Sample meeting', body: '', category: 'meetings' },
      },
    )

    expect((await admin(path)).status).toBe(404)
    expect((await admin('apply', create(id))).status).toBe(404)
    expect((await owner(path, undefined, otherTeam)).status).toBe(404)
    expect((await owner('apply', create(id), otherTeam)).status).toBe(404)
    const notesPilot = config.mexericaPersonalNotes.pilot
    const foreignPair = enroll(team, outsider)
    const hadForeignPair = notesPilot.has(foreignPair)

    notesPilot.add(foreignPair)
    try {
      const flag = (await (await owner('capability')).json()) as { features: string[] }

      expect(flag.features).not.toContain('meetingTasks')
      expect((await owner(path)).status).toBe(404)
      expect((await owner('apply', create(id))).status).toBe(404)
    } finally {
      if (!hadForeignPair) notesPilot.delete(foreignPair)
    }
    const attempts = [create(id), create(crypto.randomUUID())]
    const raced = await Promise.all(attempts.map((command) => owner('apply', command)))

    expect(raced.map(({ status }) => status)).toEqual([200, 200])
    const read = async () =>
      (await (await owner(path)).json()) as { taskId: string; stepId: string; deleted: boolean }[]
    const [firstLink] = await read()

    expect(firstLink).toMatchObject({ stepId, deleted: false })
    if (!firstLink) throw new Error('Missing meeting link')

    const extraId = crypto.randomUUID()

    expect((await owner('apply', create(extraId, anotherStep))).status).toBe(200)
    expect(await read()).toEqual([
      firstLink,
      { taskId: extraId, stepId: anotherStep, deleted: false },
    ])

    await closeDb()
    await connectDb()
    expect((await owner('apply', create(crypto.randomUUID()))).status).toBe(200)
    const snapshot = async () =>
      (await (await owner('snapshot')).json()) as {
        items: { id: string; rev: number; title: string; completedAt: string | null }[]
        meetingLinks?: unknown
      }
    const matching = (await snapshot()).items.filter((task) => task.title === fields.title)

    expect(matching.map(({ id }) => id)).toEqual([firstLink.taskId, extraId])
    expect((await snapshot()).meetingLinks).toBeUndefined()
    const change = async (kind: string, fields?: { title: string }) => {
      const item = (await snapshot()).items.find(({ id }) => id === firstLink.taskId)

      expect(
        (
          await owner('apply', {
            kind,
            opId: op(),
            id: firstLink.taskId,
            baseRev: item?.rev,
            fields,
          })
        ).status,
      ).toBe(200)
    }

    await change('item.edit', { ...fields, title: 'Renamed proposal' })
    await change('item.complete')
    expect((await snapshot()).items.find(({ id }) => id === firstLink.taskId)).toMatchObject({
      title: 'Renamed proposal',
      completedAt: expect.any(String),
    })
    expect((await read())[0]).toEqual(firstLink)
    await change('item.delete')
    expect((await owner('apply', create(crypto.randomUUID()))).status).toBe(200)
    expect((await read()).find((link) => link.stepId === stepId)).toEqual({
      ...firstLink,
      deleted: true,
    })
    const newId = crypto.randomUUID()

    expect((await owner('apply', create(newId, stepId, firstLink.taskId))).status).toBe(200)
    expect((await read()).find((link) => link.stepId === stepId)).toEqual({
      stepId,
      taskId: newId,
      deleted: false,
    })
    const replacement = (await snapshot()).items.find(({ id }) => id === newId)

    expect(
      (
        await owner('apply', {
          kind: 'item.delete',
          opId: op(),
          id: newId,
          baseRev: replacement?.rev,
        })
      ).status,
    ).toBe(200)
    expect(
      (await owner('apply', create(crypto.randomUUID(), stepId, firstLink.taskId))).status,
    ).toBe(200)
    expect((await read()).find((link) => link.stepId === stepId)).toEqual({
      stepId,
      taskId: newId,
      deleted: true,
    })
  })

  test('rechecks expiration at the transaction write boundary', async () => {
    const owner = {
      server: 'synthetic-transaction-clock',
      teamId: team.toHexString(),
      userId: second.toHexString(),
    }
    const issued = clock()
    const deadline = issued + RECEIPT_WINDOW_MS
    let checks = 0
    const service = createPersonalTasksService(mongoPersonalTasks, 'synthetic-key', () =>
      checks++ < 2 ? deadline : deadline + 1,
    )

    await expect(
      service.apply(owner, {
        kind: 'item.create',
        opId: `${String(issued)}-${crypto.randomUUID()}`,
        id: crypto.randomUUID(),
        fields: { title: 'Synthetic task', listId: 'inbox', priority: 'none', due: null },
      }),
    ).rejects.toMatchObject({ code: 'personal_tasks_expired' })
    expect(await service.snapshot(owner)).toEqual({ revision: 0, items: [], lists: [] })
  })
})
