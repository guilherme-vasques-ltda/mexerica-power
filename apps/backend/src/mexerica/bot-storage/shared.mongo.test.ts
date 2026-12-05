import { mkdtemp, rm } from 'node:fs/promises'
import { tmpdir } from 'node:os'
import { join } from 'node:path'

import { afterAll, beforeAll, beforeEach, describe, expect, test } from 'bun:test'
import { Hono } from 'hono'

import { closeDb, connectDb } from '@/lib/db'
import { errorHandler } from '@/lib/errors'
import { useAgentDb } from '@/lib/test/doubles/agent-db'
import { useConversationComputer } from '@/lib/test/doubles/conversation-computer'
import { useIdentity } from '@/lib/test/doubles/identity'
import { requireAuth } from '@/middleware/auth'

import { LocalDiskProvider } from './providers/local'
import { createBotStorageObjectRoutes, createBotStorageRoutes } from './routes'
import { storageFiles, storageSpaces, storageUsage } from './store'

import type { BotStorageRouteDeps } from './routes'
import type { AgentConversation } from '@/lib/agent/db'
import type { NuphosTeamRole } from '@/lib/identity/types'

const mongoEnabled = Boolean(process.env.TEST_MONGODB_URI)
const CREATOR = '64b5f1c2e4b0a1d2c3e4f5b1'
const POSTER = '64b5f1c2e4b0a1d2c3e4f5b2'
const READER = '64b5f1c2e4b0a1d2c3e4f5b3'
const OUTSIDER = '64b5f1c2e4b0a1d2c3e4f5b4'
const TEAM = crypto.randomUUID().replaceAll('-', '').slice(0, 24)
const LEFT = '64b5f1c2e4b0a1d2c3e4f5b5'
const GROUP = `group-${crypto.randomUUID()}`
const BOT_CHAT = `botchat-${crypto.randomUUID()}`
const conversations: Record<string, AgentConversation> = {
  [GROUP]: {
    sessionId: GROUP,
    userId: CREATOR,
    teamId: TEAM,
    kind: 'channel',
    title: 'Projeto',
    participantIds: [POSTER, READER, LEFT],
  } as AgentConversation,
  [BOT_CHAT]: {
    sessionId: BOT_CHAT,
    userId: CREATOR,
    teamId: TEAM,
    kind: 'channel',
    agentSessionIds: ['bot'],
    participantIds: [CREATOR],
  } as AgentConversation,
}
const roles: Record<string, NuphosTeamRole> = {
  [CREATOR]: 'ADMINISTRATOR',
  [POSTER]: 'EDITOR',
  [READER]: 'VIEWER',
}
let caller = CREATOR
let owner = CREATOR
let shared = true
let root = ''

useIdentity({
  authenticateToken: () => Promise.resolve({ user: { id: caller }, sessionId: 'sign-in' }),
  getTeamMembership: (userId: string, teamId: string) =>
    Promise.resolve(
      teamId.toLowerCase() === TEAM && roles[userId]
        ? ({ role: roles[userId], team: { id: TEAM, ownerID: owner } } as never)
        : null,
    ),
})
useAgentDb({
  getReadableConversation: (sessionId: string, viewer: string) => {
    const found = conversations[sessionId]
    const reads = found && (found.userId === viewer || found.participantIds?.includes(viewer))

    return Promise.resolve(reads ? found : null)
  },
})
useConversationComputer({
  canReplyIn: (conversation: { userId: string }, viewer: string) =>
    Promise.resolve(conversation.userId === viewer || viewer === POSTER),
})

const deps = (): Partial<BotStorageRouteDeps> => ({
  settings: () => ({
    enabled: true,
    shared,
    dir: root,
    maxFileBytes: 64,
    trashDays: 1,
    concurrentUploads: 2,
    s3: false,
    s3Endpoints: [],
    encryptionKeyId: 'v1',
    managed: null,
    freeBytes: 0,
    alertBytes: null,
  }),
  context: (settings) => ({
    provider: new LocalDiskProvider(root),
    maxFileBytes: settings.maxFileBytes,
    trashDays: settings.trashDays,
  }),
})
const app = new Hono()
  .route('/mexerica-storage', createBotStorageObjectRoutes(deps()))
  .route('/agent', new Hono().use('*', requireAuth).route('/', createBotStorageRoutes(deps())))
  .onError(errorHandler)

function call(path: string, method = 'GET', body?: unknown) {
  return app.request(`/agent/${path}`, {
    method,
    headers: { Authorization: 'Bearer test-token', 'content-type': 'application/json' },
    ...(body === undefined ? {} : { body: JSON.stringify(body) }),
  })
}

async function upload(space: string, name: string, folder = '') {
  const created = await call(`${space}/mexerica-storage/files`, 'POST', { folder, name, size: 1 })

  if (created.status !== 201) return { status: created.status, id: '' }
  const { file, upload: target } = (await created.json()) as {
    file: { id: string }
    upload: { url: string }
  }
  const put = await app.request(new URL(target.url).pathname, { method: 'PUT', body: 'x' })

  return { status: put.status, id: file.id }
}

describe.skipIf(!mongoEnabled)('group and team spaces', () => {
  beforeAll(async () => {
    await connectDb()
    root = await mkdtemp(join(tmpdir(), 'bot-storage-shared-'))
  })

  beforeEach(() => {
    caller = CREATOR
    owner = CREATOR
    shared = true
  })

  afterAll(async () => {
    await storageFiles().deleteMany({ teamId: TEAM })
    await storageSpaces().deleteMany({ teamId: TEAM })
    await storageUsage().deleteMany({ _id: { $in: [CREATOR, POSTER] } })
    await closeDb()
    await rm(root, { recursive: true, force: true })
  })

  test('in a group, posters write, readers only read, and the creator pays', async () => {
    caller = POSTER
    const sent = await upload(`channels/${GROUP}`, 'ata.txt', 'reuniões/2026')

    expect(sent.status).toBe(200)
    caller = READER
    const listed = (await (
      await call(`channels/${GROUP}/mexerica-storage/files?folder=reuniões/2026`)
    ).json()) as {
      files: { id: string }[]
      canWrite: boolean
    }

    expect(listed.files.map((f) => f.id)).toEqual([sent.id])
    expect(listed.canWrite).toBe(false)
    expect((await upload(`channels/${GROUP}`, 'x.txt')).status).toBe(403)
    expect(
      (await call(`channels/${GROUP}/mexerica-storage/files/${sent.id}/trash`, 'POST')).status,
    ).toBe(403)
    expect(
      (await call(`channels/${GROUP}/mexerica-storage/files/${sent.id}/download`)).status,
    ).toBe(200)
    const space = await storageSpaces().findOne({ teamId: TEAM, kind: 'group', ref: GROUP })

    expect(space?.payerUserId).toBe(CREATOR)
  })

  test('only the creator deletes a group file for good', async () => {
    caller = POSTER
    const sent = await upload(`channels/${GROUP}`, 'apagar.txt')

    await call(`channels/${GROUP}/mexerica-storage/files/${sent.id}/trash`, 'POST')
    expect(
      (await call(`channels/${GROUP}/mexerica-storage/files/${sent.id}`, 'DELETE')).status,
    ).toBe(403)
    caller = CREATOR
    expect(
      (await call(`channels/${GROUP}/mexerica-storage/files/${sent.id}`, 'DELETE')).status,
    ).toBe(200)
  })

  test('someone outside the group, or a bot’s 1:1 chat, has no group space', async () => {
    caller = OUTSIDER
    expect((await call(`channels/${GROUP}/mexerica-storage/files`)).status).toBe(404)
    caller = CREATOR
    expect((await call(`channels/${BOT_CHAT}/mexerica-storage/files`)).status).toBe(404)
  })

  test('in the team, editors write, viewers read, outsiders see nothing, the owner pays', async () => {
    caller = POSTER
    const sent = await upload(`teams/${TEAM}`, 'manual.pdf', 'docs')

    expect(sent.status).toBe(200)
    caller = READER
    expect((await call(`teams/${TEAM}/mexerica-storage/files?folder=docs`)).status).toBe(200)
    expect((await upload(`teams/${TEAM}`, 'y.txt')).status).toBe(403)
    caller = OUTSIDER
    expect((await call(`teams/${TEAM}/mexerica-storage/files`)).status).toBe(404)
    const space = await storageSpaces().findOne({ teamId: TEAM, kind: 'team', ref: TEAM })

    expect(space?.payerUserId).toBe(CREATOR)
  })

  test('someone who left the team has no way into a group they still appear in', async () => {
    caller = LEFT
    expect((await call(`channels/${GROUP}/mexerica-storage/files`)).status).toBe(404)
  })

  test('the team has one space, whatever case its id is written in', async () => {
    await call(`teams/${TEAM}/mexerica-storage/files`)
    await call(`teams/${TEAM.toUpperCase()}/mexerica-storage/files`)
    expect(await storageSpaces().countDocuments({ kind: 'team', ref: TEAM })).toBe(1)
    expect(await storageSpaces().countDocuments({ kind: 'team', ref: TEAM.toUpperCase() })).toBe(0)
  })

  test('a new team owner pays from then on, taking over what the space holds', async () => {
    caller = POSTER
    expect((await upload(`teams/${TEAM}`, 'passa.txt', 'docs')).status).toBe(200)
    const space = await storageSpaces().findOne({ kind: 'team', ref: TEAM })
    const [held] = await storageFiles()
      .aggregate<{ bytes: number }>([
        { $match: { spaceId: space?._id, state: 'ready' } },
        { $group: { _id: null, bytes: { $sum: '$size' } } },
      ])
      .toArray()
    const before = (await storageUsage().findOne({ _id: CREATOR }))?.bytes ?? 0

    owner = POSTER
    await call(`teams/${TEAM}/mexerica-storage/files`)
    expect((await storageSpaces().findOne({ _id: space?._id }))?.payerUserId).toBe(POSTER)
    expect((await storageUsage().findOne({ _id: POSTER }))?.bytes).toBe(held?.bytes)
    expect((await storageUsage().findOne({ _id: CREATOR }))?.bytes).toBe(
      before - (held?.bytes ?? 0),
    )
    await call(`teams/${TEAM}/mexerica-storage/files`)
    expect((await storageUsage().findOne({ _id: POSTER }))?.bytes).toBe(held?.bytes)
  })

  test('turning shared spaces off also closes the links already given for them', async () => {
    const created = await call(`teams/${TEAM}/mexerica-storage/files`, 'POST', {
      folder: '',
      name: 'tarde.txt',
      size: 1,
    })
    const { upload: target } = (await created.json()) as { upload: { url: string } }

    shared = false
    expect(
      (await app.request(new URL(target.url).pathname, { method: 'PUT', body: 'x' })).status,
    ).toBe(404)
  })

  test('shared spaces answer 404 while their flag is off', async () => {
    shared = false
    expect((await call(`channels/${GROUP}/mexerica-storage/files`)).status).toBe(404)
    expect((await call(`teams/${TEAM}/mexerica-storage/files`)).status).toBe(404)
  })
})
