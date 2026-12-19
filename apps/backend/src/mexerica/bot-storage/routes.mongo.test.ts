import '@/routes/agent'

import { mkdtemp, rm } from 'node:fs/promises'
import { tmpdir } from 'node:os'
import { join } from 'node:path'

import { afterAll, beforeAll, beforeEach, describe, expect, test } from 'bun:test'
import { Hono } from 'hono'

import { closeDb, connectDb } from '@/lib/db'
import { errorHandler } from '@/lib/errors'
import { useAgentDb } from '@/lib/test/doubles/agent-db'
import { useIdentity } from '@/lib/test/doubles/identity'
import { withBergaFullAccess } from '@/mexerica/berga/full-access-test-support'
import { BERGA_SOURCE } from '@/mexerica/berga/marker'
import { requireAuth } from '@/middleware/auth'

import { requestDeletion } from './deletions'
import { botSpace } from './files'
import { LocalDiskProvider } from './providers/local'
import { createBotStorageObjectRoutes, createBotStorageRoutes } from './routes'
import { storageFiles, storageSpaces, storageUsage } from './store'
import { purgeExpiredTrash } from './trash'

import type { BotStorageRouteDeps } from './routes'
import type { AgentConversation } from '@/lib/agent/db'

const mongoEnabled = Boolean(process.env.TEST_MONGODB_URI)
const OWNER = `64b5f1c2e4b0a1d2c3e4${crypto.randomUUID().slice(0, 4)}`
const TEAMMATE = '64b5f1c2e4b0a1d2c3e4f5a7'
const TEAM = `team${crypto.randomUUID().slice(0, 8)}`
const BOT = `bot-${crypto.randomUUID()}`
const CHAT = `chat-${crypto.randomUUID()}`
const BERGA = `berga-${crypto.randomUUID()}`
const conversations: Record<string, AgentConversation> = {
  [BOT]: { sessionId: BOT, userId: OWNER, teamId: TEAM, avatar: 'a' } as AgentConversation,
  [CHAT]: { sessionId: CHAT, userId: OWNER, teamId: TEAM } as AgentConversation,
  [BERGA]: {
    sessionId: BERGA,
    userId: OWNER,
    teamId: TEAM,
    metadata: { source: BERGA_SOURCE },
  } as AgentConversation,
}
let caller = OWNER
let agentRun = false
let enabled = true
let root = ''

useIdentity({
  authenticateToken: async () => ({
    user: { id: caller },
    ...(agentRun ? { agentRun: true } : { sessionId: 'sign-in' }),
  }),
})
useAgentDb({
  getReadableConversation: async (sessionId: string, viewer: string) => {
    const found = conversations[sessionId]

    // A teammate reads a Bot as Nuphos does: the bot is the owner's alone.
    return found && (viewer === found.userId || !found.avatar) ? found : null
  },
})

const deps = (): Partial<BotStorageRouteDeps> => ({
  settings: () => ({
    enabled,
    shared: false,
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
  return app.request(`/agent/bots/${path}`, {
    method,
    headers: { Authorization: 'Bearer test-token', 'content-type': 'application/json' },
    ...(body === undefined ? {} : { body: JSON.stringify(body) }),
  })
}

const relative = (url: string) => new URL(url).pathname
const list = (id: string) => call(`${id}/mexerica-storage/files?folder=gerados`)

async function upload(name: string, text: string, folder = 'gerados') {
  const created = await call(`${BOT}/mexerica-storage/files`, 'POST', {
    folder,
    name,
    size: Buffer.byteLength(text),
    contentType: 'text/plain',
  })
  const { file, upload: target } = (await created.json()) as {
    file: { id: string }
    upload: { url: string }
  }
  const put = await app.request(relative(target.url), { method: 'PUT', body: text })

  return { id: file.id, url: target.url, put }
}

describe.skipIf(!mongoEnabled)('a bot’s private storage on disk', () => {
  beforeAll(async () => {
    await connectDb()
    root = await mkdtemp(join(tmpdir(), 'bot-storage-routes-'))
  })

  beforeEach(() => {
    caller = OWNER
    agentRun = false
    enabled = true
  })

  afterAll(async () => {
    await storageFiles().deleteMany({ teamId: TEAM })
    await storageSpaces().deleteMany({ teamId: TEAM })
    await storageUsage().deleteOne({ _id: OWNER })
    await closeDb()
    await rm(root, { recursive: true, force: true })
  })

  test('the owner’s Berga opens as a Bot only with full access, and never to anyone else or an agent', async () => {
    await withBergaFullAccess(true, async () => {
      expect((await list(BERGA)).status).toBe(200)
      caller = TEAMMATE
      expect((await list(BERGA)).status).toBe(404)
      caller = OWNER
      agentRun = true
      expect((await list(BOT)).status).toBe(200)
      expect((await list(BERGA)).status).toBe(404)
      agentRun = false
      expect((await list(CHAT)).status).toBe(404)
    })
    await withBergaFullAccess(false, async () => {
      expect((await list(BERGA)).status).toBe(404)
      expect((await list(BOT)).status).toBe(200)
    })
  })

  test('the owner stores, lists, downloads, moves and renames a file', async () => {
    const { id, put } = await upload('nota.txt', 'olá mundo')

    expect(put.status).toBe(200)
    const listed = (await (await call(`${BOT}/mexerica-storage/files?folder=gerados`)).json()) as {
      files: { id: string; name: string; size: number; state: string }[]
    }

    expect(listed.files).toContainEqual(
      expect.objectContaining({ id, name: 'nota.txt', size: 10, state: 'ready' }),
    )
    const link = (await (await call(`${BOT}/mexerica-storage/files/${id}/download`)).json()) as {
      url: string
    }
    const got = await app.request(relative(link.url))

    expect(await got.text()).toBe('olá mundo')
    expect(got.headers.get('content-disposition')).toContain('attachment')
    expect(got.headers.get('x-content-type-options')).toBe('nosniff')
    const moved = await call(`${BOT}/mexerica-storage/files/${id}`, 'PATCH', {
      folder: 'gerados/relatórios',
      name: 'final.txt',
    })

    expect(((await moved.json()) as { file: { folder: string; name: string } }).file).toMatchObject(
      {
        folder: 'gerados/relatórios',
        name: 'final.txt',
      },
    )
    const top = (await (await call(`${BOT}/mexerica-storage/files?folder=gerados`)).json()) as {
      folders: string[]
    }

    expect(top.folders).toContain('relatórios')
  })

  test('a second file with the same name gets a free name', async () => {
    await upload('dup.txt', 'a')
    const second = await upload('dup.txt', 'b')
    const file = await storageFiles().findOne({ _id: second.id })

    expect(file?.name).toBe('dup (2).txt')
  })

  test('an upload link works once, and only for the declared size', async () => {
    const short = await upload('short.txt', 'abc')

    expect(short.put.status).toBe(200)
    expect((await app.request(relative(short.url), { method: 'PUT', body: 'abc' })).status).toBe(
      409,
    )
    const created = await call(`${BOT}/mexerica-storage/files`, 'POST', {
      folder: 'gerados',
      name: 'long.txt',
      size: 3,
    })
    const { upload: target } = (await created.json()) as { upload: { url: string } }

    expect(
      (await app.request(relative(target.url), { method: 'PUT', body: 'abcdef' })).status,
    ).toBe(400)
    expect((await app.request(relative(target.url), { method: 'PUT', body: 'abc' })).status).toBe(
      200,
    )
    expect(
      (
        await call(`${BOT}/mexerica-storage/files`, 'POST', {
          folder: 'gerados',
          name: 'big',
          size: 65,
        })
      ).status,
    ).toBe(413)
  })

  test('trash keeps the file and its usage until it is deleted for good', async () => {
    const before = (await storageUsage().findOne({ _id: OWNER }))?.bytes ?? 0
    const { id } = await upload('lixo.txt', '12345')

    expect((await storageUsage().findOne({ _id: OWNER }))?.bytes).toBe(before + 5)
    expect((await call(`${BOT}/mexerica-storage/files/${id}`, 'DELETE')).status).toBe(409)
    await call(`${BOT}/mexerica-storage/files/${id}/trash`, 'POST')
    const trash = (await (await call(`${BOT}/mexerica-storage/files?trash=true`)).json()) as {
      files: { id: string; purgeAfter?: string }[]
    }

    expect(trash.files.find((file) => file.id === id)?.purgeAfter).toBeString()
    const usage = (await (await call(`${BOT}/mexerica-storage/usage`)).json()) as {
      trash: { bytes: number }
    }

    expect(usage.trash.bytes).toBe(5)
    await call(`${BOT}/mexerica-storage/files/${id}/restore`, 'POST')
    await call(`${BOT}/mexerica-storage/files/${id}/trash`, 'POST')
    expect((await call(`${BOT}/mexerica-storage/files/${id}`, 'DELETE')).status).toBe(200)
    expect(await storageFiles().findOne({ _id: id })).toBeNull()
    expect((await storageUsage().findOne({ _id: OWNER }))?.bytes).toBe(before)
  })

  test('a file being deleted for good can no longer be restored', async () => {
    const { id } = await upload('corrida.txt', 'abc')

    await call(`${BOT}/mexerica-storage/files/${id}/trash`, 'POST')
    await storageFiles().updateOne({ _id: id }, { $set: { purgingAt: new Date() } })
    expect((await call(`${BOT}/mexerica-storage/files/${id}/restore`, 'POST')).status).toBe(409)
    expect((await call(`${BOT}/mexerica-storage/files/${id}`, 'DELETE')).status).toBe(409)
    expect((await storageFiles().findOne({ _id: id }))?.trashedAt).toBeDate()
    await storageFiles().updateOne(
      { _id: id },
      { $set: { purgingAt: new Date(Date.now() - 11 * 60_000) } },
    )
    expect((await call(`${BOT}/mexerica-storage/files/${id}`, 'DELETE')).status).toBe(200)
    expect(await storageFiles().findOne({ _id: id })).toBeNull()
  })

  test('expired trash is deleted for good, and only that', async () => {
    const { id } = await upload('velho.txt', 'x')
    const kept = await upload('novo.txt', 'y')

    await call(`${BOT}/mexerica-storage/files/${id}/trash`, 'POST')
    await call(`${BOT}/mexerica-storage/files/${kept.id}/trash`, 'POST')
    await storageFiles().updateOne({ _id: id }, { $set: { purgeAfter: new Date(0) } })
    await purgeExpiredTrash({
      provider: new LocalDiskProvider(root),
      maxFileBytes: 64,
      trashDays: 1,
    })
    expect(await storageFiles().findOne({ _id: id })).toBeNull()
    expect(await storageFiles().findOne({ _id: kept.id })).not.toBeNull()
  })

  test('an agent run may trash a file but never delete it for good', async () => {
    const { id } = await upload('agente.txt', 'x')

    agentRun = true
    expect((await call(`${BOT}/mexerica-storage/files/${id}/trash`, 'POST')).status).toBe(200)
    expect((await call(`${BOT}/mexerica-storage/files/${id}`, 'DELETE')).status).toBe(403)
    expect(await storageFiles().findOne({ _id: id })).not.toBeNull()
  })

  test('only the person confirms a bot’s request to delete for good', async () => {
    const { id } = await upload('pedido.txt', 'x')
    const space = await botSpace({ teamId: TEAM, sessionId: BOT, userId: OWNER })
    const asked = await requestDeletion(space, [id], 'espaço')
    const listed = (await (await call(`${BOT}/mexerica-storage/deletions`)).json()) as {
      deletions: { id: string }[]
    }

    expect(listed.deletions.map((d) => d.id)).toContain(asked._id)
    agentRun = true
    expect(
      (await call(`${BOT}/mexerica-storage/deletions/${asked._id}/confirm`, 'POST')).status,
    ).toBe(403)
    agentRun = false
    caller = TEAMMATE
    expect(
      (await call(`${BOT}/mexerica-storage/deletions/${asked._id}/confirm`, 'POST')).status,
    ).toBe(404)
    caller = OWNER
    expect(
      await (await call(`${BOT}/mexerica-storage/deletions/${asked._id}/confirm`, 'POST')).json(),
    ).toEqual({ deleted: 1 })
    expect(await storageFiles().findOne({ _id: id })).toBeNull()
  })

  test('nobody else reaches the private space, a teammate included', async () => {
    const { id } = await upload('segredo.txt', 'x')

    caller = TEAMMATE
    expect((await call(`${BOT}/mexerica-storage/files?folder=gerados`)).status).toBe(404)
    expect((await call(`${BOT}/mexerica-storage/usage`)).status).toBe(404)
    expect((await call(`${BOT}/mexerica-storage/files/${id}/download`)).status).toBe(404)
    expect((await call(`${BOT}/mexerica-storage/files/${id}/trash`, 'POST')).status).toBe(404)
  })

  test('a conversation that is not a bot has no space', async () => {
    expect((await call(`${CHAT}/mexerica-storage/files?folder=gerados`)).status).toBe(404)
  })

  test('a file id from another space is not found', async () => {
    const { id } = await upload('meu.txt', 'x')

    await storageFiles().updateOne({ _id: id }, { $set: { spaceId: 'other-space' } })
    expect((await call(`${BOT}/mexerica-storage/files/${id}/download`)).status).toBe(404)
  })

  test('bad folders and names are refused', async () => {
    for (const body of [
      { folder: '../x', name: 'a', size: 1 },
      { folder: 'recebidos/sub', name: 'a', size: 1 },
      { folder: 'gerados', name: '../a', size: 1 },
    ])
      expect((await call(`${BOT}/mexerica-storage/files`, 'POST', body)).status).toBe(400)
  })

  test('every route answers 404 while the flag is off, as an old server would', async () => {
    const { url } = await upload('off.txt', 'x')

    enabled = false
    expect((await call(`${BOT}/mexerica-storage/files?folder=gerados`)).status).toBe(404)
    expect((await app.request(relative(url))).status).toBe(404)
  })
})
