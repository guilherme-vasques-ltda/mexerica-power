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

import { MAX_BODY } from './model'
import { createPersonalNotesRoutes } from './routes'
import {
  createPersonalNotesService,
  eraseAccountPersonalNotes,
  eraseTeamPersonalNotes,
  setupPersonalNotesIndexes,
} from './store'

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
const note = (title: string, body = '', category = '') => ({ title, body, category })

function server() {
  const routes = createPersonalNotesRoutes({
    enabled: ({ teamId, userId }) => allowed.has(`${teamId}:${userId}`),
    server: 'https://synthetic.invalid',
    service: createPersonalNotesService('synthetic-key'),
  })
  const scoped = new Hono()
  const app = new Hono()

  scoped.use('*', requireTeamMember())
  scoped.route('/personal-notes/v1', routes)
  app.onError(errorHandler)
  app.use('*', requireUserOrConversationAuth)
  app.route('/teams/:teamId', scoped)

  return app
}

async function seed(ids: ObjectId[]) {
  const now = new Date()

  await users().insertMany(
    ids.map((_id) => ({
      _id,
      email: `${_id.toHexString()}@example.test`,
      name: 'Sample person',
      username: _id.toHexString(),
      language: 'en',
      avatarURL: '',
      createdAt: now,
      updatedAt: now,
    })) as never,
  )
}

describe.skipIf(!hasMongo)('personal notes with real sessions, membership, and MongoDB', () => {
  const savedDb = config.mongoDb
  const testDb = `nuphos_test_personal_notes_${new ObjectId().toHexString()}`

  beforeAll(async () => {
    await closeDb()
    Object.assign(config, { mongoDb: testDb })
    await connectDb()
    await setupPersonalNotesIndexes()
    await seed(userIds)
    const now = new Date()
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

    return (path: string, body?: object, workspace = team, expected = user) =>
      app.request(`/teams/${workspace.toHexString()}/personal-notes/v1/${path}`, {
        method: body ? 'POST' : 'GET',
        headers: {
          Authorization: `Bearer ${token}`,
          'X-Mexerica-Expected-User': expected.toHexString(),
          'Content-Type': 'application/json',
        },
        body: body && JSON.stringify(body),
      })
  }
  const json = async (response: Response) => (await response.json()) as Record<string, any>

  test('creates, finds, edits, and deletes only the owner’s notes, across a restart', async () => {
    const mine = await signIn(owner)
    const admin = await signIn(colleague)
    const outside = await signIn(outsider)

    expect(await json(await mine('capability'))).toMatchObject({
      personalNotes: true,
      version: 1,
      noteExtras: 1,
    })
    expect((await outside('notes')).status).toBe(403)
    expect((await admin('notes', undefined, team, owner)).status).toBe(404)
    expect((await mine('notes?q=a')).status).toBe(400)
    expect(await json(await mine('notes'))).toEqual({ notes: [] })

    const id = crypto.randomUUID()
    const long = `Início ${'texto longo '.repeat(8_000)}fim`.slice(0, MAX_BODY)
    const markup = '<img src=x onerror="alert(1)">'
    const create = {
      kind: 'note.create',
      id,
      opId: op(),
      fields: note('Mercado A.B', long, 'Casa'),
    }
    const [first, retry] = await Promise.all([mine('apply', create), mine('apply', create)])

    expect([first.status, retry.status]).toEqual([200, 200])
    expect(await json(first)).toEqual({ id, rev: 1 })
    expect(await json(retry)).toEqual({ id, rev: 1 })
    const other = crypto.randomUUID()

    expect(
      (
        await mine('apply', {
          kind: 'note.create',
          id: other,
          opId: op(),
          fields: note('', markup),
        })
      ).status,
    ).toBe(200)
    expect(
      (
        await admin('apply', {
          kind: 'note.create',
          id: crypto.randomUUID(),
          opId: op(),
          fields: note('Mercado do admin'),
        })
      ).status,
    ).toBe(200)

    const restarted = await signIn(owner, server())
    const listed = (await json(await restarted('notes'))).notes

    expect(listed).toHaveLength(2)
    const summary = listed.find((row: { id: string }) => row.id === id)

    expect(summary.preview).toHaveLength(240)
    expect(summary.body).toBeUndefined()
    expect((await json(await restarted(`notes/${id}`))).body).toBe(long)
    expect((await json(await restarted(`notes/${other}`))).body).toBe(markup)
    expect((await restarted('notes/not-an-id')).status).toBe(404)
    expect((await admin(`notes/${id}`)).status).toBe(409)

    const found = async (query: string, as = restarted) =>
      (await json(await as('search', { query }))).notes.map((row: { id: string }) => row.id)

    expect(await found('mercado a.b')).toEqual([id])
    expect(await found('Mercado A?B')).toEqual([])
    expect(await found('FIM')).toEqual([id])
    expect(await found('onerror')).toEqual([other])
    expect(await found('casa')).toEqual([id])
    expect(await found('Mercado', admin)).toHaveLength(1)
    expect(await found('Mercado', admin)).not.toContain(id)

    const edit = {
      kind: 'note.edit',
      id,
      opId: op(),
      baseRev: 1,
      fields: note('Mercado', 'versão 1'),
    }
    const rival = { ...edit, opId: op(), fields: note('Mercado', 'versão 2') }
    const results = await Promise.all([mine('apply', edit), mine('apply', rival)])

    expect(results.map((response) => response.status).toSorted((a, b) => a - b)).toEqual([200, 409])
    const loser = results.find((response) => response.status === 409)

    expect((await json(loser!)).error.code).toBe('personal_notes_conflict')
    const winner = (await json(await mine(`notes/${id}`))).body === 'versão 1' ? edit : rival

    expect(await json(await mine('apply', winner))).toEqual({ id, rev: 2 })
    expect((await mine('apply', { ...winner, fields: note('Outro') })).status).toBe(409)

    expect((await mine('apply', { kind: 'note.delete', id, opId: op(), baseRev: 1 })).status).toBe(
      409,
    )
    expect(
      await json(await mine('apply', { kind: 'note.delete', id, opId: op(), baseRev: 2 })),
    ).toEqual({
      id,
      rev: null,
    })
    const gone = await json(
      await mine('apply', { kind: 'note.edit', id, opId: op(), baseRev: 2, fields: note('X') }),
    )

    expect(gone.error.code).toBe('personal_notes_gone')
    expect(await found('Mercado', await signIn(owner, server()))).toEqual([])

    await revokeAllUserSessions(owner.toHexString())
    expect((await mine('notes')).status).toBe(401)
  })

  test('refuses writes after leaving the team and erases by team and by account', async () => {
    const leaving = new ObjectId()
    const now = new Date()

    await seed([leaving])
    await teams().updateMany({ _id: { $in: [team, otherTeam] } }, {
      $push: { members: { userId: leaving, role: 'VIEWER', joinedAt: now } },
    } as never)
    const service = createPersonalNotesService('synthetic-key')
    const scope = (workspace: ObjectId) => ({
      server: 'https://synthetic.invalid',
      teamId: workspace.toHexString(),
      userId: leaving.toHexString(),
    })
    const write = (workspace: ObjectId) =>
      service.apply(scope(workspace), {
        kind: 'note.create',
        id: crypto.randomUUID(),
        opId: op(),
        fields: note('Nota C', 'texto'),
      })

    await write(team)
    await write(otherTeam)
    await teams().updateOne(
      { _id: team, 'members.userId': leaving },
      { $set: { 'members.$.deletedAt': new Date() } },
    )
    await expect(write(team)).rejects.toThrow('Not found')
    await eraseTeamPersonalNotes(team.toHexString())
    expect(await service.list(scope(team))).toEqual([])
    expect(await service.list(scope(otherTeam))).toHaveLength(1)
    await eraseAccountPersonalNotes(leaving.toHexString())
    expect(await service.list(scope(otherTeam))).toEqual([])
    await expect(write(otherTeam)).rejects.toThrow('Not found')
  })

  test('an edit from an app that does not know color, pin or archive keeps them', async () => {
    const mine = await signIn(owner)
    const id = crypto.randomUUID()
    const plain = crypto.randomUUID()
    const read = async (noteId: string) => json(await mine(`notes/${noteId}`))

    await mine('apply', {
      kind: 'note.create',
      id,
      opId: op(),
      fields: { ...note('Com cor', 'texto'), color: 'yellow', pinned: true, archived: true },
    })
    await mine('apply', { kind: 'note.create', id: plain, opId: op(), fields: note('Sem cor') })
    expect(await read(plain)).toMatchObject({ color: '', pinned: false, archived: false })
    const listed = (await json(await mine('notes'))).notes.find(
      (row: { id: string }) => row.id === id,
    )

    expect(listed).toMatchObject({ color: 'yellow', pinned: true, archived: true })

    const old = await mine('apply', {
      kind: 'note.edit',
      id,
      opId: op(),
      baseRev: 1,
      fields: note('Com cor, editada', 'texto novo'),
    })

    expect(old.status).toBe(200)
    expect(await read(id)).toMatchObject({
      title: 'Com cor, editada',
      body: 'texto novo',
      color: 'yellow',
      pinned: true,
      archived: true,
      rev: 2,
    })
    await mine('apply', {
      kind: 'note.edit',
      id,
      opId: op(),
      baseRev: 2,
      fields: {
        ...note('Com cor, editada', 'texto novo'),
        color: '',
        pinned: false,
        archived: false,
      },
    })
    expect(await read(id)).toMatchObject({ color: '', pinned: false, archived: false, rev: 3 })
    expect(
      (
        await mine('apply', {
          kind: 'note.edit',
          id,
          opId: op(),
          baseRev: 3,
          fields: { ...note('X'), color: 'neon' },
        })
      ).status,
    ).toBe(400)
  })
})
