import { mkdtemp, readdir, rm } from 'node:fs/promises'
import { tmpdir } from 'node:os'
import { join } from 'node:path'

import { afterAll, afterEach, beforeAll, beforeEach, describe, expect, test } from 'bun:test'
import { Hono } from 'hono'
import { ObjectId } from 'mongodb'

import { config } from '@/config'
import { upsertConversationShell } from '@/lib/agent/db/conversations'
import { agentConversations } from '@/lib/agent/db/shared'
import { closeDb, connectDb } from '@/lib/db'
import { errorHandler } from '@/lib/errors'
import { createUserSession, userSessions } from '@/lib/identity/sessions'
import { teams, users } from '@/lib/identity/shared'
import { requireAuth } from '@/middleware/auth'
import { agent } from '@/routes/agent'

import { storageContext } from '../bot-storage/context'
import { createBotStorageRoutes } from '../bot-storage/routes'
import {
  ensureBotStorageIndexes,
  storageFiles,
  storageSpaces,
  storageUsage,
} from '../bot-storage/store'
import { documents } from '../drive/storage'

import { runBotDeletion } from './run'
import { handOverVoiceRequest, voiceRequests } from '../voice/relay/call-requests'

import { botDeletions } from './store'

import type { DriveDoc, DriveInput } from '../drive/contract'
import type { AgentConversation } from '@/lib/agent/db/shared'

const TEAM = new ObjectId().toHexString()
const OWNER = new ObjectId().toHexString()
const COLLEAGUE = new ObjectId().toHexString()
const people = [OWNER, COLLEAGUE]
const sessions = new Map<string, string>()
const original = config.mexericaBotStorage
const drive = `/teams/${TEAM}/drive/documents`
let root = ''
let bot = ''
let group = ''

const app = new Hono()
  .route(
    '/agent',
    new Hono()
      .use('*', requireAuth)
      .route('/', createBotStorageRoutes({ context: () => storageContext() })),
  )
  .route('/agent', agent)
  .onError(errorHandler)

const call = (user: string, path: string, method = 'GET', body?: unknown) =>
  app.request(`/agent${path}`, {
    method,
    headers: {
      Authorization: `Bearer ${sessions.get(user)}`,
      'content-type': 'application/json',
    },
    ...(body === undefined ? {} : { body: JSON.stringify(body) }),
  })

async function create(input: Partial<DriveInput>) {
  const response = await call(OWNER, drive, 'POST', {
    title: 'Plano',
    content: 'segredo da dona',
    folder: '',
    template: false,
    ...input,
  })

  expect(response.status).toBe(201)

  return (await response.json()) as DriveDoc
}

const edit = (user: string, id: string, version: number) =>
  call(user, `${drive}/${id}`, 'PATCH', {
    version,
    change: { action: 'edit', title: 'Plano', content: 'nova', folder: '', template: false },
  })
const listed = async (user: string) =>
  ((await (await call(user, drive)).json()) as DriveDoc[]).map((doc) => doc.id)

const conversation = (sessionId: string, changes: Partial<AgentConversation>) =>
  agentConversations().insertOne({
    sessionId,
    teamId: TEAM,
    userId: OWNER,
    title: 'Ajudante',
    firstMessage: '',
    messageCount: 0,
    createdAt: new Date(),
    lastActiveAt: new Date(),
    generalAccess: 'none',
    ...changes,
  })

/** Saves a conversation from elsewhere under an id. */
const importChat = (user: string, sessionId: string) =>
  call(user, `/conversations/${sessionId}/transcript?teamId=${TEAM}`, 'PUT', {
    teamId: TEAM,
    title: 'Outro',
    import: true,
    agentRuntime: 'claude-code',
    messages: [{ id: crypto.randomUUID(), role: 'user', parts: [{ type: 'text', text: 'oi' }] }],
  })

/** What opening a new Bot does, with an id the person picked. */
const openBot = (userId: string, sessionId: string) =>
  upsertConversationShell({
    sessionId,
    userId,
    teamId: TEAM,
    title: 'Outro',
    firstMessage: '',
    agentRuntime: 'claude-code',
    bot: { avatar: '07-ada', change: { type: 'bot', at: new Date() } as never },
  })

async function deleteBot() {
  await agentConversations().updateOne({ sessionId: bot }, { $set: { archivedAt: new Date() } })
  const path = `/bots/${bot}/mexerica-deletion?teamId=${TEAM}`
  const preview = (await (await call(OWNER, path)).json()) as Record<string, unknown>

  expect((await call(OWNER, path, 'POST', { name: 'Ajudante' })).status).toBe(202)
  for (let i = 0; i < 100; i++) {
    if ((await botDeletions().findOne({ _id: bot }))?.state === 'done') return preview
    await Bun.sleep(20)
  }
  throw new Error('the deletion did not finish')
}

describe.skipIf(!process.env.TEST_MONGODB_URI)('the documents of a deleted Bot', () => {
  beforeAll(async () => {
    await connectDb()
    await ensureBotStorageIndexes()
    root = await mkdtemp(join(tmpdir(), 'bot-documents-'))
    const now = new Date()

    for (const user of people) {
      await users().insertOne({
        _id: new ObjectId(user),
        name: user,
        username: user,
        email: `${user}@example.invalid`,
        language: 'en',
        avatarURL: '',
        createdAt: now,
        updatedAt: now,
      })
      sessions.set(user, await createUserSession(user))
    }
    await teams().insertOne({
      _id: new ObjectId(TEAM),
      name: 'Fixture',
      avatarUrl: '',
      ownerID: new ObjectId(OWNER),
      contactEmails: [],
      createdAt: now,
      updatedAt: now,
      members: [
        { userId: new ObjectId(OWNER), role: 'ADMINISTRATOR', joinedAt: now },
        { userId: new ObjectId(COLLEAGUE), role: 'EDITOR', joinedAt: now },
      ],
    })
  })

  beforeEach(async () => {
    config.mexericaBotStorage = {
      ...original,
      enabled: true,
      shared: true,
      botDeletion: true,
      dir: root,
      maxFileBytes: 1024,
      freeBytes: null,
      device: false,
      managed: null,
      s3: false,
      driveServerDisk: true,
    }
    bot = crypto.randomUUID()
    group = crypto.randomUUID()
    await conversation(bot, { avatar: '07-ada' })
    await conversation(group, {
      kind: 'channel',
      group: true,
      agentSessionIds: [bot],
      participantIds: [COLLEAGUE],
    })
  })

  afterEach(async () => {
    config.mexericaBotStorage = original
    const mine = { teamId: TEAM }

    await Promise.all([
      documents().deleteMany(mine),
      agentConversations().deleteMany(mine),
      storageFiles().deleteMany(mine),
      storageSpaces().deleteMany(mine),
      botDeletions().deleteMany(mine),
      voiceRequests().deleteMany(mine),
      storageUsage().deleteMany({ _id: { $in: people } }),
    ])
  })

  afterAll(async () => {
    await teams().deleteOne({ _id: new ObjectId(TEAM) })
    await userSessions().deleteMany({ userId: { $in: people } })
    await users().deleteMany({ _id: { $in: people.map((user) => new ObjectId(user)) } })
    await rm(root, { recursive: true, force: true })
    await closeDb()
  })

  test('the id of a deleted Bot is not used again, through the routes', async () => {
    const own = await create({ scope: 'bot', ref: bot })

    await handOverVoiceRequest(
      { id: crypto.randomUUID(), sessionId: bot, userId: OWNER, teamId: TEAM },
      'Pedido a apagar',
      async (id) => ({ id }),
    )
    expect(await voiceRequests().countDocuments({ sessionId: bot })).toBe(1)
    await deleteBot()
    expect(await voiceRequests().countDocuments({ sessionId: bot })).toBe(0)
    const [saved, made] = [
      await importChat(COLLEAGUE, bot),
      await call(COLLEAGUE, `/conversations/${bot}/bot?teamId=${TEAM}`, 'POST', {}),
    ]

    expect([saved.status, made.status]).toEqual([409, 404])
    expect(await agentConversations().countDocuments({ sessionId: bot })).toBe(0)
    expect(await listed(COLLEAGUE)).toEqual([])
    expect((await call(COLLEAGUE, `${drive}/${own.id}`)).status).toBe(404)
    expect((await edit(COLLEAGUE, own.id, 1)).status).toBe(404)
    // Any other id is saved as before.
    expect((await importChat(COLLEAGUE, crypto.randomUUID())).status).toBe(200)
  })

  test('the id of a deleted Bot is not used again by anything that opens a conversation', async () => {
    const own = await create({ scope: 'bot', ref: bot })

    expect((await call(COLLEAGUE, `${drive}/${own.id}`)).status).toBe(404)
    await deleteBot()
    await expect(openBot(COLLEAGUE, bot)).rejects.toMatchObject({ status: 409 })
    expect(await agentConversations().countDocuments({ sessionId: bot })).toBe(0)
    expect((await call(COLLEAGUE, `${drive}/${own.id}`)).status).toBe(404)
    expect((await edit(COLLEAGUE, own.id, 1)).status).toBe(404)
    expect(await listed(COLLEAGUE)).toEqual([])
    // Neither can its owner, and any other id still opens.
    await expect(openBot(OWNER, bot)).rejects.toMatchObject({ status: 409 })
    expect(await openBot(COLLEAGUE, crypto.randomUUID())).toEqual({ isNew: true })
  })

  test('no document or permission of a deleted Bot is left behind', async () => {
    const own = await create({ scope: 'bot', ref: bot })
    const personal = await create({ scope: 'personal' })

    await documents().updateOne(
      { _id: personal.id },
      { $set: { grants: [{ kind: 'bot', id: bot, role: 'editor' }] } },
    )
    await deleteBot()
    await conversation(bot, { avatar: '07-ada', userId: COLLEAGUE })
    expect((await call(COLLEAGUE, `${drive}/${own.id}`)).status).toBe(404)
    expect((await edit(COLLEAGUE, own.id, 1)).status).toBe(404)
    expect(await listed(COLLEAGUE)).toEqual([])
    expect((await documents().findOne({ _id: personal.id }))?.grants).toEqual([])
  })

  test('its documents are shown before and go with every revision; the others stay', async () => {
    const own = await create({ scope: 'bot', ref: bot })
    const kept = [
      await create({ scope: 'personal' }),
      await create({ scope: 'group', ref: group }),
      await create({ scope: 'team' }),
    ].map((doc) => doc.id)

    expect((await edit(OWNER, own.id, 1)).status).toBe(200)
    await documents().updateOne(
      { _id: kept[0]! },
      { $set: { grants: [{ kind: 'bot', id: bot, role: 'reader' }] } },
    )
    const files = await storageFiles().find({ teamId: TEAM, folder: own.id }).toArray()
    const bytes = files.reduce((sum, file) => sum + file.size, 0)
    const before = (await storageUsage().findOne({ _id: OWNER }))!.bytes
    const preview = await deleteBot()

    expect(files).toHaveLength(2)
    expect(preview).toMatchObject({
      deletes: {
        files: { count: 0, bytes: 0, onComputer: 0 },
        documents: { count: 1, bytes, onComputer: 0 },
      },
      keeps: { documents: 1 },
    })
    expect(await botDeletions().findOne({ _id: bot })).toMatchObject({
      freedFiles: 2,
      freedBytes: bytes,
    })
    expect((await storageUsage().findOne({ _id: OWNER }))!.bytes).toBe(before - bytes)
    expect(new Set(await documents().distinct('_id', { teamId: TEAM }))).toEqual(new Set(kept))
    expect(await storageSpaces().countDocuments({ kind: 'document', ref: own.id })).toBe(0)
    const onDisk = (await readdir(root, { recursive: true })).join('\n')

    for (const file of files) expect(onDisk).not.toContain(file.objectKey.split('/').at(-1)!)
    for (const id of kept) expect((await call(OWNER, `${drive}/${id}`)).status).toBe(200)
  })

  test('a document whose place does not answer waits, and goes on the next pass', async () => {
    const own = await create({ scope: 'bot', ref: bot })

    await storageFiles().updateMany(
      { folder: own.id },
      {
        $set: {
          location: {
            provider: 'device',
            teamId: TEAM,
            spaceId: 'gone',
            userId: OWNER,
            deviceId: 'off',
          },
        },
      },
    )
    await agentConversations().updateOne({ sessionId: bot }, { $set: { archivedAt: new Date() } })
    const path = `/bots/${bot}/mexerica-deletion?teamId=${TEAM}`

    expect(await (await call(OWNER, path)).json()).toMatchObject({
      deletes: { documents: { count: 1, onComputer: 1 } },
    })
    expect((await call(OWNER, path, 'POST', { name: 'Ajudante' })).status).toBe(202)
    for (let i = 0; i < 100; i++) {
      if ((await botDeletions().findOne({ _id: bot }))?.waiting) break
      await Bun.sleep(20)
    }
    expect(await botDeletions().findOne({ _id: bot })).toMatchObject({
      state: 'running',
      waiting: 'computer',
      freedFiles: 0,
    })
    expect(await documents().countDocuments({ _id: own.id })).toBe(1)
    // The id is refused while the deletion waits, too.
    expect((await importChat(COLLEAGUE, bot)).status).toBe(409)
    expect(await agentConversations().countDocuments({ sessionId: bot })).toBe(0)
    await storageFiles().updateMany(
      { folder: own.id },
      { $set: { location: { provider: 'local' } } },
    )
    await runBotDeletion({ context: storageContext() }, bot)
    expect(await botDeletions().findOne({ _id: bot })).toMatchObject({
      state: 'done',
      freedFiles: 1,
    })
    expect(await documents().countDocuments({ _id: own.id })).toBe(0)
  })
})
