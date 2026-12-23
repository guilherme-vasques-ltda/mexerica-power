// MEP-1678: the credential a turn receives reaches the reminders of its own conversation only.
// Real MongoDB, the token the runtime is handed and the real team routes.
// Runs when TEST_MONGODB_URI is set.
import { afterAll, afterEach, beforeAll, beforeEach, describe, expect, test } from 'bun:test'
import { Hono } from 'hono'
import { ObjectId } from 'mongodb'

import { config } from '@/config'
import { agentConversations } from '@/lib/agent/db/shared'
import { reminders, setupReminderIndexes } from '@/lib/agent/reminders'
import { previewSessionAccess } from '@/lib/claude-code-preview/credentials-mcp'
import { closeDb, connectDb } from '@/lib/db'
import { errorHandler } from '@/lib/errors'
import { teams, users } from '@/lib/identity/shared'
import { agentRemindersRoutes } from '@/routes/agent-reminders'
import { teamsRoutes } from '@/routes/teams'

const id = () => new ObjectId().toHexString()
const owner = id()
const teamA = id()
const teamB = id()
const here = crypto.randomUUID()
const sameTeam = crypto.randomUUID()
const otherTeam = crypto.randomUUID()
const sessions = [here, sameTeam, otherTeam]
const now = new Date()
const later = () => new Date(Date.now() + 3_600_000)
let token = ''

const app = new Hono()
  .route('/agent/reminders', agentRemindersRoutes)
  .route('/teams', teamsRoutes)
  .onError(errorHandler)

type Body = { error?: { code?: string }; id?: string; text?: string; reminders?: { id: string }[] }

async function call(method: string, path: string, body?: object) {
  const response = await app.request(path, {
    method,
    headers: { authorization: `Bearer ${token}`, 'content-type': 'application/json' },
    ...(body ? { body: JSON.stringify(body) } : {}),
  })
  const json = (await response.json().catch(() => null)) as Body | null

  return { status: response.status, code: json?.error?.code, json }
}

const mount = (teamId: string) => `/teams/${teamId}/agent-reminders`
const create = (dedupeKey: string) =>
  call('POST', mount(teamA), { text: 'mine', dueAt: later().toISOString(), dedupeKey })
const ids: Record<string, string> = {}

describe.skipIf(!process.env.TEST_MONGODB_URI)('the reminders a turn reaches', () => {
  beforeAll(async () => {
    if (config.mongoUri !== process.env.TEST_MONGODB_URI || !/test/i.test(config.mongoDb))
      throw new Error('Use an isolated Mongo test database')
    await connectDb()
    await setupReminderIndexes()
    await users().insertOne({
      _id: new ObjectId(owner),
      name: owner,
      username: owner,
      email: `${owner}@example.invalid`,
      language: 'en',
      avatarURL: '',
      createdAt: now,
      updatedAt: now,
    })
    await teams().insertMany(
      [teamA, teamB].map((teamId) => ({
        _id: new ObjectId(teamId),
        name: 'Test',
        avatarUrl: '',
        ownerID: new ObjectId(owner),
        contactEmails: [],
        createdAt: now,
        updatedAt: now,
        members: [{ userId: new ObjectId(owner), role: 'ADMINISTRATOR' as const, joinedAt: now }],
      })),
    )
  })

  beforeEach(async () => {
    const row = {
      userId: owner,
      title: 'private',
      firstMessage: 'hi',
      messageCount: 0,
      createdAt: now,
      lastActiveAt: now,
    }

    await agentConversations().insertMany([
      { ...row, sessionId: here, teamId: teamA },
      { ...row, sessionId: sameTeam, teamId: teamA },
      { ...row, sessionId: otherTeam, teamId: teamB },
    ] as never)
    for (const [sessionId, teamId] of [
      [here, teamA],
      [sameTeam, teamA],
      [otherTeam, teamB],
    ] as const) {
      const _id = new ObjectId()

      ids[sessionId] = _id.toHexString()
      await reminders().insertOne({
        _id,
        userId: owner,
        teamId,
        sessionId,
        text: 'private words',
        dueAt: later(),
        timeZone: 'UTC',
        status: 'pending',
        attempts: 0,
        nextAttemptAt: later(),
        dedupeKey: `key-${sessionId}`,
        createdAt: now,
      })
    }
    const access = await previewSessionAccess(here, teamA, owner, owner, {
      backendUrl: 'http://backend.test',
      includeCustomMcp: false,
    })

    token = access.runtimeEnv?.NUPHOS_TOKEN ?? ''
    expect(token).not.toBe('')
  })

  afterEach(async () => {
    await reminders().deleteMany({ userId: owner })
    await agentConversations().deleteMany({ sessionId: { $in: sessions } })
  })

  afterAll(async () => {
    await teams().deleteMany({ _id: { $in: [teamA, teamB].map((t) => new ObjectId(t)) } })
    await users().deleteOne({ _id: new ObjectId(owner) })
    await closeDb()
  })

  test('its credential does not sign in as the person', async () => {
    expect((await call('GET', '/agent/reminders')).status).toBe(401)
  })

  test('its credential is refused under another team', async () => {
    expect((await call('GET', mount(teamB))).status).toBe(403)
    expect((await call('DELETE', `${mount(teamB)}/${ids[otherTeam]}`)).status).toBe(403)
  })

  test('it lists, reads, cancels and settles only its own conversation', async () => {
    const listed = await call('GET', mount(teamA))

    expect(listed.json?.reminders?.map((r) => r.id)).toEqual([ids[here]!])
    for (const other of [sameTeam, otherTeam]) {
      const at = `${mount(teamA)}/${ids[other]}`

      expect((await call('GET', at)).status).toBe(404)
      expect((await call('DELETE', at)).status).toBe(404)
      expect((await call('POST', `${at}/ack`, { outcome: 'done' })).status).toBe(404)
      expect((await reminders().findOne({ _id: new ObjectId(ids[other]) }))?.status).toBe('pending')
    }
    expect((await call('DELETE', `${mount(teamA)}/${ids[here]}`)).status).toBe(200)
  })

  for (const [where, sessionId] of [
    ['another team', otherTeam],
    ['another conversation of the same team', sameTeam],
  ] as const)
    test(`a reused dedupeKey does not reveal a reminder of ${where}`, async () => {
      const answer = await create(`key-${sessionId}`)

      expect(answer).toMatchObject({ status: 409, code: 'dedupe_key_in_use' })
      expect(JSON.stringify(answer.json)).not.toContain('private words')
    })

  test('a retried create still returns the reminder it made', async () => {
    const first = await create('retry')
    const again = await create('retry')

    expect([first.status, again.status]).toEqual([201, 200])
    expect(again.json?.id).toBe(first.json!.id!)
  })
})
