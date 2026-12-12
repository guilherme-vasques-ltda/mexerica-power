// Modified by Guilherme Vasques Ltda for Mexerica. See NOTICE.
import { afterAll, afterEach, beforeAll, describe, expect, test } from 'bun:test'
import { Hono } from 'hono'
import { ObjectId } from 'mongodb'

import { config } from '@/config'
import { closeDb, connectDb } from '@/lib/db'
import { errorHandler } from '@/lib/errors'
import { createUserSession, userSessions } from '@/lib/identity/sessions'
import { teams, users } from '@/lib/identity/shared'
import { leaveTeam, removeUserFromTeam } from '@/lib/identity/team-removal'
import { signNuphosToken } from '@/lib/identity/token'
import { requireAuth } from '@/middleware/auth'

import { SHARED_PROJECT_DATA } from '../team-data/shared-project-data'

import { createSharedProjectRoutes } from './routes'
import { sharedProjects } from './store'

const id = () => new ObjectId().toHexString()
const team = id()
const second = id()
const admin = id()
const owner = id()
const editor = id()
const reader = id()
const external = id()
const actors = [admin, owner, editor, reader, external]
const members = actors.slice(0, 4)
const now = new Date()
const tokens = new Map<string, string>()
const app = new Hono()
  .use('*', requireAuth)
  .route('/agent', createSharedProjectRoutes())
  .onError(errorHandler)
const content = { name: 'Titanos', note: 'Document database decisions', decisions: ['Use SQL'] }
const grants = [
  { id: reader, role: 'reader' },
  { id: editor, role: 'editor' },
]
const call = (user: string, path = '', method = 'GET', body?: unknown, teamId = team) =>
  app.request(`/agent/teams/${teamId}/shared-projects${path}`, {
    method,
    headers: {
      authorization: `Bearer ${tokens.get(user) ?? user}`,
      'content-type': 'application/json',
    },
    ...(body === undefined ? {} : { body: JSON.stringify(body) }),
  })
const patch = (user: string, key: string, change: unknown) => call(user, `/${key}`, 'PATCH', change)
const edit = { action: 'edit', revision: 1, content: { ...content, note: 'Updated' } }
const access = { action: 'access', revision: 1, grants: [] }
const remove = { action: 'remove', revision: 1 }

async function create() {
  const res = await call(owner, '', 'POST', { content, grants })
  const item = (await res.json()) as { id: string }

  expect(res.status, JSON.stringify(item)).toBe(201)

  return item.id
}

describe.skipIf(!process.env.TEST_MONGODB_URI)('Synchronized project memory', () => {
  beforeAll(async () => {
    if (config.mongoUri !== process.env.TEST_MONGODB_URI || !/test/i.test(config.mongoDb))
      throw new Error('Use an isolated Mongo test database')
    await connectDb()
    for (const user of actors) {
      await users().insertOne({
        _id: new ObjectId(user),
        name: user,
        username: user,
        email: `${user}@example.invalid`,
        avatarURL: '',
        language: 'en',
        createdAt: now,
        updatedAt: now,
      })
      tokens.set(user, await createUserSession(user))
    }
    for (const group of [team, second]) {
      await teams().insertOne({
        _id: new ObjectId(group),
        ownerID: new ObjectId(admin),
        name: group,
        avatarUrl: '',
        contactEmails: [],
        createdAt: now,
        updatedAt: now,
        members: members.map((user) => ({
          userId: new ObjectId(user),
          joinedAt: now,
          role: user === admin ? 'ADMINISTRATOR' : 'EDITOR',
        })),
      })
    }
  })
  afterEach(async () => {
    await sharedProjects().deleteMany({ teamId: { $in: [team, second] } })
    await teams().updateOne(
      { _id: new ObjectId(team) },
      { $unset: { 'members.$[].deletedAt': '' } },
    )
  })
  afterAll(async () => {
    if (!tokens.size) return
    await userSessions().deleteMany({ userId: { $in: actors } })
    await users().deleteMany({ _id: { $in: actors.map((user) => new ObjectId(user)) } })
    await teams().deleteMany({ _id: { $in: [new ObjectId(team), new ObjectId(second)] } })
    await closeDb()
  })
  test('human opt-in only, explicit readers, cross-team isolation and narrow list projection', async () => {
    const key = await create()

    expect((await call(signNuphosToken(owner, 60))).status).toBe(403)
    expect((await call(external, `/${key}`)).status).toBe(404)
    expect((await call(admin, `/${key}`)).status).toBe(404)
    expect((await call(owner, `/${key}`, 'GET', undefined, second)).status).toBe(404)
    expect(await (await call(admin)).json()).toMatchObject({ items: [] })
    const result = await call(reader, `/${key}`)

    expect(result.headers.get('cache-control')).toContain('no-store')
    expect(await result.json()).toEqual({ ...content, id: key, revision: 1, role: 'reader' })
    expect(await (await call(editor)).json()).toMatchObject({
      items: [{ id: key, name: 'Titanos', role: 'editor' }],
    })
    expect(JSON.stringify(await (await call(editor)).json())).not.toContain('Use SQL')
    expect(await (await call(owner, `/${key}`)).json()).toMatchObject({ role: 'owner', grants })
  })
  test('two devices of one person can sync without granting another member access', async () => {
    const otherDevice = await createUserSession(owner)
    const result = await call(owner, '', 'POST', { content, grants: [] })
    const { id: key } = (await result.json()) as { id: string }

    expect(result.status).toBe(201)
    expect(await (await call(otherDevice, `/${key}`)).json()).toMatchObject({
      ...content,
      role: 'owner',
      grants: [],
    })
    expect((await call(reader, `/${key}`)).status).toBe(404)
    expect((await patch(otherDevice, key, edit)).status).toBe(200)
    expect(await (await call(owner, `/${key}`)).json()).toMatchObject({
      note: 'Updated',
      revision: 2,
    })
    expect((await patch(owner, key, edit)).status).toBe(409)
    expect((await patch(owner, key, { ...access, revision: 2, grants })).status).toBe(200)
    expect((await call(reader, `/${key}`)).status).toBe(200)
  })
  test('paths, credentials and extra fields never become a project or a grant', async () => {
    for (const bad of [
      { folders: ['/private'] },
      { note: '/Users/name/project' },
      { note: 'See /workspaces/Titanos/AGENTS.md' },
      { note: 'C:\\Projects\\repo' },
      { note: 'password: "hunter2-s3cret"' },
      { decisions: [{ text: 'ok', sessionId: 'private' }] },
      { wikiId: 'hidden' },
      { decisions: ['x'.repeat(501)] },
    ]) {
      expect(
        (await call(owner, '', 'POST', { content: { ...content, ...bad }, grants })).status,
      ).toBe(400)
    }
    for (const candidate of [
      [...grants, ...grants],
      [{ id: external, role: 'editor' }],
      [{ id: owner, role: 'reader' }],
    ]) {
      expect((await call(owner, '', 'POST', { content, grants: candidate })).status).toBe(403)
    }
    expect(await sharedProjects().countDocuments({ teamId: team })).toBe(0)
  })
  test('only owner can grant or delete. A stale revision cannot restore revoked access', async () => {
    const key = await create()

    expect((await patch(reader, key, edit)).status).toBe(403)
    expect((await patch(editor, key, access)).status).toBe(403)
    expect((await patch(editor, key, remove)).status).toBe(403)
    expect((await patch(owner, key, access)).status).toBe(200)
    expect((await patch(owner, key, { ...access, grants })).status).toBe(409)
    expect((await patch(editor, key, edit)).status).toBe(404)
    expect((await call(reader, `/${key}`)).status).toBe(404)
    expect((await patch(owner, key, remove)).status).toBe(409)
    expect((await patch(owner, key, { ...remove, revision: 2 })).status).toBe(200)
    expect((await call(owner, `/${key}`)).status).toBe(404)
  })
  test('revocation survives an inactive account left in the grant list without allowing its promotion', async () => {
    const key = await create()
    const user = { _id: new ObjectId(reader) }

    await users().updateOne(user, { $set: { deletedAt: now } })
    try {
      expect(
        (await patch(owner, key, { ...access, grants: [{ id: reader, role: 'editor' }] })).status,
      ).toBe(403)
      expect(
        (await patch(owner, key, { ...access, grants: [{ id: reader, role: 'reader' }] })).status,
      ).toBe(200)
      expect((await call(editor, `/${key}`)).status).toBe(404)
    } finally {
      await users().updateOne(user, { $unset: { deletedAt: '' } })
    }
  })
  test('edits race on revision even when two devices update the same account', async () => {
    const key = await create()
    const edits = await Promise.all([patch(editor, key, edit), patch(editor, key, edit)])

    expect(edits.map((r) => r.status).sort((a, b) => a - b)).toEqual([200, 409])
    expect(await (await call(reader, `/${key}`)).json()).toMatchObject({
      note: 'Updated',
      revision: 2,
    })
    expect((await patch(editor, key, { ...edit, revision: 2, grants })).status).toBe(400)
  })
  test('departure and a later invitation never resurrect grants or access to a departed owner', async () => {
    const key = await create()

    expect(await removeUserFromTeam(team, editor, admin)).toBe('removed')
    expect(await leaveTeam(team, reader)).toBe('left')
    await teams().updateOne(
      { _id: new ObjectId(team) },
      { $unset: { 'members.$[].deletedAt': '' } },
    )
    expect((await call(editor, `/${key}`)).status).toBe(404)
    expect((await call(reader, `/${key}`)).status).toBe(404)
    expect((await patch(owner, key, { ...access, revision: 3, grants })).status).toBe(200)
    expect(await leaveTeam(team, owner)).toBe('left')
    expect((await call(reader, `/${key}`)).status).toBe(404)
    await teams().updateOne(
      { _id: new ObjectId(team) },
      { $unset: { 'members.$[].deletedAt': '' } },
    )
    expect(await (await call(owner, `/${key}`)).json()).toMatchObject({ grants: [], revision: 5 })
  })
  test('concurrent grants and departures serialize on the team and stay revoked', async () => {
    const key = await create()

    expect((await patch(owner, key, access)).status).toBe(200)
    const [result, departure] = await Promise.all([
      patch(owner, key, { ...access, revision: 2, grants }),
      leaveTeam(team, reader),
    ])

    expect([200, 403]).toContain(result.status)
    expect(departure).toBe('left')
    await teams().updateOne(
      { _id: new ObjectId(team) },
      { $unset: { 'members.$[].deletedAt': '' } },
    )
    expect((await call(reader, `/${key}`)).status).toBe(404)
  })
  test('account and team erasure clean ownership and grants', async () => {
    const key = await create()
    const policy = SHARED_PROJECT_DATA[0]!

    await policy.eraseAccount!(reader)
    expect((await call(reader, `/${key}`)).status).toBe(404)
    await policy.eraseAccount!(owner)
    expect((await call(owner, `/${key}`)).status).toBe(404)
    await create()
    await policy.eraseTeam!(team)
    expect(await sharedProjects().countDocuments({ teamId: team })).toBe(0)
  })
})
