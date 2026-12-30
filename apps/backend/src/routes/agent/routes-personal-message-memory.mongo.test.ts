// Modified by Guilherme Vasques Ltda for Mexerica. See NOTICE.
import { afterAll, beforeAll, beforeEach, describe, expect, test } from 'bun:test'
import { Hono } from 'hono'
import { ObjectId } from 'mongodb'

import { config } from '@/config'
import { agentConversations, agentMessages } from '@/lib/agent/db/shared'
import { agentMemories, searchMemoryRecords } from '@/lib/agent/memory-native/store'
import { getMemoryProvider } from '@/lib/agent/memory-slots'
import { closeDb, connectDb, db } from '@/lib/db'
import { errorHandler } from '@/lib/errors'
import { createUserSession, userSessions } from '@/lib/identity/sessions'
import { teams, users } from '@/lib/identity/shared'
import { signNuphosToken } from '@/lib/identity/token'
import { settings, updatePreferences } from '@/mexerica/memory-control/settings'
import { agent } from '@/routes/agent'

import type { AgentConversation, AgentMessage } from '@/lib/agent/db/shared'

const user = new ObjectId()
const other = new ObjectId()
const team = new ObjectId()
const secondTeam = new ObjectId()
const userId = user.toHexString()
const teamId = team.toHexString()
const owner = { userId, teamId }
const sessionId = crypto.randomUUID()
const messageId = crypto.randomUUID()
const route = `conversations/${sessionId}/personal-memory`
const app = new Hono().route('/agent', agent).onError(errorHandler)
const now = new Date()
let token: string
let otherToken: string

function call(
  path = route,
  opts: { auth?: string; team?: string; body?: unknown; method?: string } = {},
) {
  const params = new URLSearchParams({ teamId: opts.team ?? teamId, scope: 'personal' })

  return app.request(`/agent/${path}${path.includes('?') ? '&' : '?'}${params}`, {
    method: opts.method ?? (opts.body ? 'POST' : 'GET'),
    headers: { authorization: `Bearer ${opts.auth ?? token}`, 'content-type': 'application/json' },
    ...(opts.body ? { body: JSON.stringify(opts.body) } : {}),
  })
}
const prepare = () => call(`${route}?messageId=${messageId}`)
const text = 'Marina aprova as artes da campanha Aurora.'
const post = () => call(route, { body: { messageId, fingerprint: 'f'.repeat(64), text } })

async function confirm(value = text) {
  const response = await prepare()

  expect(response.status).toBe(200)
  const draft = (await response.json()) as { text: string; fingerprint: string }

  return { ...draft, text: value, messageId }
}

async function patchTask(patch: Partial<AgentConversation>) {
  await agentConversations().updateOne({ sessionId }, { $set: patch })
}
async function patchMessage(patch: Partial<AgentMessage>) {
  await agentMessages().updateOne({ sessionId, messageId }, { $set: patch })
}

describe.skipIf(!process.env.TEST_MONGODB_URI)('Personal memory from a private app message', () => {
  beforeAll(async () => {
    if (config.mongoUri !== process.env.TEST_MONGODB_URI || !/test/i.test(config.mongoDb))
      throw new Error('Use an isolated Mongo test database')
    await connectDb()
    await getMemoryProvider('native')!.setup()
    for (const _id of [user, other]) {
      const id = _id.toHexString()

      await users().insertOne({
        _id,
        name: id,
        username: id,
        email: `${id}@example.invalid`,
        language: 'en',
        avatarURL: '',
        createdAt: now,
        updatedAt: now,
      })
    }
    for (const _id of [team, secondTeam])
      await teams().insertOne({
        _id,
        name: 'Test',
        avatarUrl: '',
        ownerID: user,
        contactEmails: [],
        createdAt: now,
        updatedAt: now,
        members: [user, other].map((userId) => ({ userId, role: 'ADMINISTRATOR', joinedAt: now })),
      })
    token = await createUserSession(userId)
    otherToken = await createUserSession(other.toHexString())
  })

  async function clear() {
    await agentMemories().deleteMany({ teamId })
    await agentMessages().deleteMany({ sessionId })
    await agentConversations().deleteMany({ sessionId })
    await settings().deleteMany(owner)
    await db().collection('mexerica_memory_writes').deleteMany({ teamId })
    await teams().updateOne({ _id: team }, { $unset: { memoryOff: '' } })
  }

  beforeEach(async () => {
    await clear()
    await agentConversations().insertOne({
      ...owner,
      sessionId,
      title: 'App task',
      firstMessage: 'A Marina',
      messageCount: 1,
      createdAt: now,
      lastActiveAt: now,
      metadata: { source: 'app' },
      generalAccess: 'none',
    })
    await agentMessages().insertOne({
      userId,
      sessionId,
      messageId,
      index: 0,
      role: 'user',
      parts: [{ type: 'text', text: 'A Marina' }],
      metadata: {
        version: 1,
        sender: { type: 'user', id: userId, displayName: 'Owner' },
        source: 'nuphos',
        sentAt: now.toISOString(),
      },
      createdAt: now,
      updatedAt: now,
    })
  })

  afterAll(async () => {
    if (!token) return
    await clear()
    await teams().deleteMany({ _id: { $in: [team, secondTeam] } })
    await users().deleteMany({ _id: { $in: [user, other] } })
    await userSessions().deleteMany({ userId: { $in: [userId, other.toHexString()] } })
    await closeDb()
  })

  test('records the edited, signed-in owner confirmation once and follows correction and forget', async () => {
    expect(await (await call()).json()).toEqual({ eligible: true })
    expect(((await (await prepare()).json()) as { text: string }).text).toBe('A Marina')
    expect(await agentMemories().countDocuments({ teamId })).toBe(0)
    const body = await confirm()
    const saved = await Promise.all([call(route, { body }), call(route, { body })])
    const results = await Promise.all(
      saved.map(async (response) => {
        expect(response.status).toBe(200)

        return (await response.json()) as { memoryId: string; existing: boolean }
      }),
    )
    const memoryId = results[0]!.memoryId
    const row = await agentMemories().findOne({ _id: new ObjectId(memoryId) })

    expect(results.map((result) => result.memoryId)).toEqual([memoryId, memoryId])
    expect(results.filter((result) => !result.existing)).toHaveLength(1)
    expect(row).toMatchObject({
      text,
      teamId,
      ownerUserId: userId,
      scope: 'personal',
      origin: 'human',
    })
    expect(row?.recallTerms).toBeUndefined()
    const search = () =>
      searchMemoryRecords(userId, teamId, 'Quem aprova artes Aurora?', 8, { sessionId })

    expect((await search())[0]?.text).toBe(text)
    const changed = await call(`memories/${memoryId}/manage`, {
      body: { revision: 0, action: 'correct', text: 'Carla aprova as artes da campanha Aurora.' },
    })

    expect(changed.status).toBe(200)
    expect((await search())[0]?.text).toBe('Carla aprova as artes da campanha Aurora.')
    expect((await call(route, { body })).status).toBe(409)
    const removed = await call(`memories/${memoryId}/manage`, {
      body: { revision: 1, action: 'forget' },
    })

    expect(removed.status).toBe(200)
    expect(await search()).toEqual([])
    expect((await call(route, { body })).status).toBe(409)
  })

  test('requires a current signed-in owner and team and rejects a changed or removed message', async () => {
    const body = await confirm()

    expect((await call(route, { body, auth: signNuphosToken(userId, 60) })).status).toBe(403)
    expect((await call(route, { body, auth: otherToken })).status).toBe(409)
    expect((await call(route, { body, team: secondTeam.toHexString() })).status).toBe(409)
    expect((await call(route, { body: { ...body, scope: 'team' } })).status).toBe(400)
    await patchMessage({ parts: [{ type: 'text', text: 'A Carla' }] })
    expect((await call(route, { body })).status).toBe(409)
    await patchMessage({ textRemovedAt: now })
    expect((await prepare()).status).toBe(404)
    expect(await agentMemories().countDocuments({ teamId })).toBe(0)
  })

  test.each([
    ['team', async () => teams().updateOne({ _id: team }, { $set: { memoryOff: true } })],
    ['pause', () => updatePreferences(owner, { revision: 0, paused: true })],
    [
      'ignored',
      () =>
        updatePreferences(owner, { revision: 0, ignoreSource: { id: sessionId, enabled: true } }),
    ],
    [
      'temporary',
      () =>
        updatePreferences(owner, { revision: 0, temporaryTask: { id: sessionId, enabled: true } }),
    ],
    ['shared', () => patchTask({ participantIds: [other.toHexString()] })],
    ['project', () => patchTask({ mexericaProjectId: 'example' })],
    ['project Bot work', () => patchTask({ projectBotId: 'project-bot' })],
    ['reserved', () => patchTask({ reservedMemberId: 'reserved-bot' })],
    ['external', () => patchTask({ metadata: { source: 'agent.trigger' } })],
  ])('rechecks source eligibility at submit time (%s)', async (_label, block) => {
    const body = await confirm()

    await block()
    expect(await (await call()).json()).toEqual({ eligible: false })
    expect((await prepare()).status).toBe(404)
    expect((await call(route, { body })).status).toBe(409)
    expect(await agentMemories().countDocuments({ teamId })).toBe(0)
  })

  test('rejects unauthored, synthetic, pasted and secret-bearing sources and secret edits', async () => {
    const body = await confirm('postgres://app:supersecret1@host/db')

    expect((await call(route, { body })).status).toBe(409)
    await patchMessage({ parts: [{ type: 'text', text: body.text }] })
    expect((await prepare()).status).toBe(404)
    await patchMessage({ parts: [{ type: 'text', text: '```pasted-text\nA Marina\n```' }] })
    expect((await prepare()).status).toBe(404)
    await patchMessage({ parts: [{ type: 'text', text }], turnKind: 'plan-approval' })
    expect((await prepare()).status).toBe(404)
    await agentMessages().updateOne({ sessionId, messageId }, { $unset: { turnKind: '' } })
    await patchMessage({
      metadata: {
        version: 1,
        sender: { type: 'agent', id: 'worker', displayName: 'Worker' },
        source: 'nuphos',
        sentAt: now.toISOString(),
      },
    })
    expect((await prepare()).status).toBe(404)
    expect((await post()).status).toBe(409)
    expect(await agentMemories().countDocuments({ teamId })).toBe(0)
  })
})
