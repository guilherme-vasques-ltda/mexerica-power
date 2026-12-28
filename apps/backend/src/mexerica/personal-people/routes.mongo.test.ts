import { afterAll, beforeAll, describe, expect, test } from 'bun:test'
import { Hono } from 'hono'
import { ObjectId } from 'mongodb'

import { config } from '@/config'
import { closeDb, connectDb, db } from '@/lib/db'
import { errorHandler } from '@/lib/errors'
import { createUserSession, revokeAllUserSessions, userSessions } from '@/lib/identity/sessions'
import { teams, users } from '@/lib/identity/shared'
import { requireTeamMember } from '@/middleware/auth'
import { requireUserOrConversationAuth } from '@/routes/teams/conversation-auth'

import { createPersonalPeopleRoutes } from './routes'
import {
  createPersonalPeopleService,
  eraseAccountPersonalPeople,
  eraseTeamPersonalPeople,
  mongoPersonalPeople,
  hasPersonalDate,
  setupPersonalPeopleIndexes,
} from './store'

import type { Fields } from './model'

const hasMongo = Boolean(
  process.env.TEST_MONGODB_URI && process.env.TEST_MONGODB_URI === config.mongoUri,
)
const owner = new ObjectId()
const colleague = new ObjectId()
const outsider = new ObjectId()
const team = new ObjectId()
const otherTeam = new ObjectId()
const userIds = [owner, colleague, outsider]
const allowed = new Set<string>()
const enroll = (workspace: ObjectId, account: ObjectId) =>
  allowed.add(`${workspace.toHexString()}:${account.toHexString()}`)
const op = () => `${String(Date.now())}-${crypto.randomUUID()}`
const person = (name: string): Fields => ({
  name,
  relation: 'Família',
  notes: '',
  dates: [{ id: crypto.randomUUID(), label: 'Aniversário', month: 2, day: 29, year: 2028 }],
  routines: [
    {
      id: crypto.randomUUID(),
      label: 'Ligar',
      unit: 'month',
      every: 1,
      start: '2026-01-31',
      lastDone: null,
      paused: false,
    },
  ],
})

function server() {
  const routes = createPersonalPeopleRoutes({
    enabled: ({ teamId, userId }) => allowed.has(`${teamId}:${userId}`),
    server: 'https://synthetic.invalid',
    service: createPersonalPeopleService(mongoPersonalPeople, 'synthetic-key'),
  })
  const scoped = new Hono()
  const app = new Hono()

  scoped.use('*', requireTeamMember())
  scoped.route('/personal-people/v1', routes)
  app.onError(errorHandler)
  app.use('*', requireUserOrConversationAuth)
  app.route('/teams/:teamId', scoped)

  return app
}

describe.skipIf(!hasMongo)('personal people with real sessions, membership, and MongoDB', () => {
  const savedDb = config.mongoDb
  const testDb = `nuphos_test_personal_people_${new ObjectId().toHexString()}`

  beforeAll(async () => {
    await closeDb()
    Object.assign(config, { mongoDb: testDb })
    await connectDb()
    await setupPersonalPeopleIndexes()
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
        name: _id.equals(team) ? 'Equipe A' : 'Equipe B',
        ownerID: colleague,
        contactEmails: [],
        avatarUrl: '',
        members: _id.equals(team)
          ? [member(owner, 'VIEWER'), member(colleague, 'ADMINISTRATOR')]
          : [member(owner, 'VIEWER')],
        createdAt: now,
        updatedAt: now,
      })),
    )
    for (const [workspace, account] of [
      [team, owner],
      [team, colleague],
      [team, outsider],
      [otherTeam, owner],
    ] as const)
      enroll(workspace, account)
  })

  afterAll(async () => {
    await userSessions().deleteMany({ userId: { $in: userIds.map((id) => id.toHexString()) } })
    if (db().databaseName === testDb) await db().dropDatabase()
    await closeDb()
    Object.assign(config, { mongoDb: savedDb })
  })

  async function signIn(user: ObjectId, app = server()) {
    const token = await createUserSession(user.toHexString())
    const call = (path: string, body?: object, workspace = team, expected = user) =>
      app.request(`/teams/${workspace.toHexString()}/personal-people/v1/${path}`, {
        method: body ? 'POST' : 'GET',
        headers: {
          Authorization: `Bearer ${token}`,
          'X-Mexerica-Expected-User': expected.toHexString(),
          'Content-Type': 'application/json',
        },
        body: body && JSON.stringify(body),
      })

    return call
  }
  const json = async (response: Response) => (await response.json()) as Record<string, any>

  test('keeps each person’s records private, once-only, and saved across a restart', async () => {
    const mine = await signIn(owner)
    const admin = await signIn(colleague)
    const outside = await signIn(outsider)

    expect((await mine('capability')).status).toBe(200)
    expect(await json(await mine('capability'))).toMatchObject({
      personalPeople: true,
      version: 1,
      personExtras: 1,
    })
    expect((await outside('capability')).status).toBe(403)
    expect((await admin('snapshot', undefined, team, owner)).status).toBe(404)
    expect((await mine('snapshot?all=1')).status).toBe(400)

    const id = crypto.randomUUID()
    const create = { kind: 'person.create', id, opId: op(), fields: person('Pessoa A') }
    const [first, second] = await Promise.all([mine('apply', create), mine('apply', create)])

    expect([first.status, second.status]).toEqual([200, 200])
    expect(await json(first)).toEqual(await json(second))
    const who = {
      server: 'https://synthetic.invalid',
      teamId: team.toHexString(),
      userId: owner.toHexString(),
    }

    expect(await hasPersonalDate(who, 'Aniversário', id, 2, 29)).toBe(true)
    expect(await hasPersonalDate(who, 'Aniversário', undefined, 2, 29)).toBe(true)
    expect(await hasPersonalDate(who, 'Aniversário', crypto.randomUUID(), 2, 29)).toBe(false)
    expect(await hasPersonalDate(who, 'Aniversário', id, 2, 28)).toBe(false)
    expect(await hasPersonalDate(who, 'Pessoa A', id, 2, 29)).toBe(false)
    expect(
      await hasPersonalDate({ ...who, userId: colleague.toHexString() }, 'Aniversário', id, 2, 29),
    ).toBe(false)
    expect(
      await hasPersonalDate({ ...who, teamId: otherTeam.toHexString() }, 'Aniversário', id, 2, 29),
    ).toBe(false)
    const twin = {
      kind: 'person.create',
      id: crypto.randomUUID(),
      opId: op(),
      fields: person('Pessoa A'),
    }

    expect((await mine('apply', twin)).status).toBe(200)
    expect((await mine('apply', { ...create, fields: person('Outra') })).status).toBe(409)

    const restarted = await signIn(owner, server())
    const saved = await json(await restarted('snapshot'))

    expect(saved.people.map((row: { name: string }) => row.name)).toEqual(['Pessoa A', 'Pessoa A'])
    expect(saved.people[0].dates[0]).toMatchObject({ month: 2, day: 29, year: 2028 })
    expect((await json(await admin('snapshot'))).people).toEqual([])
    expect((await json(await mine('snapshot', undefined, otherTeam))).people).toEqual([])

    const edit = { kind: 'person.edit', id, opId: op(), baseRev: 1, fields: person('Pessoa B') }
    const stale = { ...edit, opId: op(), fields: person('Pessoa C') }
    const [edited, lost] = await Promise.all([mine('apply', edit), mine('apply', stale)])

    expect([edited.status, lost.status].toSorted((a, b) => a - b)).toEqual([200, 409])
    expect(
      (await mine('apply', { kind: 'person.delete', id, opId: op(), baseRev: 99 })).status,
    ).toBe(409)
    const after = await json(await mine('snapshot'))
    const row = after.people.find((entry: { id: string }) => entry.id === id)

    expect(
      (await mine('apply', { kind: 'person.delete', id, opId: op(), baseRev: row.rev })).status,
    ).toBe(200)
    expect((await json(await (await signIn(owner))('snapshot'))).people).toHaveLength(1)

    await revokeAllUserSessions(owner.toHexString())
    expect((await mine('snapshot')).status).toBe(401)
    expect((await mine('apply', twin)).status).toBe(401)
  })

  test('refuses a write once the member leaves, and erases by team and by account', async () => {
    const leaving = new ObjectId()
    const now = new Date()

    await users().insertOne({
      _id: leaving,
      email: `${leaving.toHexString()}@example.test`,
      name: 'Sample person',
      username: leaving.toHexString(),
      language: 'en',
      avatarURL: '',
      createdAt: now,
      updatedAt: now,
    } as never)
    await teams().updateMany({ _id: { $in: [team, otherTeam] } }, {
      $push: { members: { userId: leaving, role: 'VIEWER', joinedAt: now } },
    } as never)
    enroll(team, leaving)
    enroll(otherTeam, leaving)
    const service = createPersonalPeopleService(mongoPersonalPeople, 'synthetic-key')
    const scope = (workspace: ObjectId) => ({
      server: 'https://synthetic.invalid',
      teamId: workspace.toHexString(),
      userId: leaving.toHexString(),
    })
    const write = (workspace: ObjectId) =>
      service.apply(scope(workspace), {
        kind: 'person.create',
        id: crypto.randomUUID(),
        opId: op(),
        fields: person('Pessoa C'),
      })

    await write(team)
    await write(otherTeam)
    await teams().updateOne(
      { _id: team, 'members.userId': leaving },
      { $set: { 'members.$.deletedAt': new Date() } },
    )
    await expect(write(team)).rejects.toThrow('Not found')

    await eraseTeamPersonalPeople(team.toHexString())
    expect((await service.snapshot(scope(team))).people).toEqual([])
    expect((await service.snapshot(scope(otherTeam))).people).toHaveLength(1)

    await eraseAccountPersonalPeople(leaving.toHexString())
    expect((await service.snapshot(scope(otherTeam))).people).toEqual([])
    await expect(write(otherTeam)).rejects.toThrow('Not found')
  })

  test('a contact is saved, and an edit from an app that does not know it keeps it', async () => {
    const mine = await signIn(owner)
    const id = crypto.randomUUID()
    const find = async () =>
      (await json(await mine('snapshot'))).people.find((row: { id: string }) => row.id === id)

    await mine('apply', {
      kind: 'person.create',
      id,
      opId: op(),
      fields: { ...person('Pessoa D'), contact: '+55 11 90000-0000' },
    })
    const created = await find()

    expect(created.contact).toBe('+55 11 90000-0000')
    expect(
      (
        await mine('apply', {
          kind: 'person.edit',
          id,
          opId: op(),
          baseRev: created.rev,
          fields: person('Pessoa D editada'),
        })
      ).status,
    ).toBe(200)
    expect(await find()).toMatchObject({ name: 'Pessoa D editada', contact: '+55 11 90000-0000' })
  })
})
