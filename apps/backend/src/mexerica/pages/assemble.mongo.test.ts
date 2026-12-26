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
import { requireAuth } from '@/middleware/auth'

import { LocalDiskProvider } from '../bot-storage/providers/local'
import { storageFiles, storageSpaces, storageUsage } from '../bot-storage/store'
import { savePrototype } from '../prototypes/save'
import { prototypes } from '../prototypes/store'

import { cdnFiles } from './cdn-files'
import { createPagesRoutes } from './routes'

import type { AgentConversation } from '@/lib/agent/db'

const OWNER = `64b5f1c2e4b0a1d2c3e4${crypto.randomUUID().slice(0, 4)}`
const TEAM = `team${crypto.randomUUID().slice(0, 8)}`
const BOT = `bot-${crypto.randomUUID()}`
const LIBRARY = 'https://cdn.jsdelivr.net/npm/chart.js'
const INSIDE = 'http://169.254.169.254/latest'
let root = ''
let caller = OWNER
let signedIn: string | undefined
let library: string | null = null
let asked: string[] = []
let sent: { html: string }[] = []

useIdentity({ authenticateToken: async () => ({ user: { id: caller }, sessionId: signedIn }) })
useAgentDb({
  getReadableConversation: async (sessionId: string) =>
    sessionId === BOT
      ? ({ sessionId: BOT, userId: OWNER, teamId: TEAM, avatar: 'a' } as AgentConversation)
      : null,
})

const gateway = Bun.serve({
  port: 0,
  hostname: '127.0.0.1',
  async fetch(request) {
    sent.push(((await request.json()) as { input: { html: string } }).input)

    return Response.json({ result: { pageId: crypto.randomUUID(), version: 1 } })
  },
})
const storage = () => ({
  provider: new LocalDiskProvider(root),
  maxFileBytes: 1_000_000,
  trashDays: 1,
})
const files = () =>
  cdnFiles(async (url) => {
    asked.push(url)
    if (library === null) throw new Error('down')

    return new Response(library)
  })
const settings = () => ({ url: `http://127.0.0.1:${String(gateway.port)}`, key: 'k' })
const app = new Hono()
  .route(
    '/agent',
    new Hono().use('*', requireAuth).route('/', createPagesRoutes(settings, { storage, files })),
  )
  .onError(errorHandler)
const call = (artifact: string, rest = '', body?: unknown) =>
  app.request(`/agent/mexerica-pages/bots/${BOT}/prototypes/${artifact}${rest}`, {
    method: body === undefined ? 'GET' : 'POST',
    headers: { Authorization: 'Bearer test-token', 'content-type': 'application/json' },
    ...(body === undefined ? {} : { body: JSON.stringify(body) }),
  })
const save = (artifactId: string, content: string) =>
  savePrototype(
    storage(),
    { teamId: TEAM, sessionId: BOT, userId: OWNER },
    { artifactId, title: 'Painel', content },
  )
const confirm = (extra: object = {}) => ({ version: 1, requestId: crypto.randomUUID(), ...extra })

describe.skipIf(!process.env.TEST_MONGODB_URI)('publishing without the file', () => {
  beforeAll(async () => {
    await connectDb()
    root = await mkdtemp(join(tmpdir(), 'pages-assemble-'))
    await save('painel', `<script src="${LIBRARY}"></script><img src="${INSIDE}"><p>Olá</p>`)
    await save('grande', `<script src="${LIBRARY}"></script>`.repeat(3))
  })
  beforeEach(() => {
    caller = OWNER
    signedIn = 'signed-in-app'
    library = 'window.Chart=1'
    asked = []
    sent = []
  })
  afterAll(async () => {
    await prototypes().deleteMany({ teamId: TEAM })
    await storageFiles().deleteMany({ teamId: TEAM })
    await storageSpaces().deleteMany({ teamId: TEAM })
    await storageUsage().deleteOne({ _id: OWNER })
    await closeDb()
    await gateway.stop(true)
    await rm(root, { recursive: true, force: true })
  })

  test('the check says what will not work, and the server publishes the file it built', async () => {
    const check = await call('painel', '/versions/1/check')

    expect(await check.json()).toEqual({ missing: [INSIDE], tooLarge: false })
    expect(sent).toEqual([])
    expect((await call('painel', '', confirm({ missing: [INSIDE] }))).status).toBe(201)
    expect(sent[0]!.html).toContain('<script>window.Chart=1</script>')
    expect(sent[0]!.html).toContain('<p>Olá</p>')
    expect(sent[0]!.html).toContain("default-src 'none'")
    expect(new Set(asked)).toEqual(new Set([LIBRARY]))
  })

  test('a file worse than the one confirmed does not go online', async () => {
    library = null
    const refused = await call('painel', '', confirm({ missing: [INSIDE] }))

    expect(refused.status).toBe(409)
    expect(await refused.json()).toMatchObject({ error: { code: 'pages_conflict' } })
    expect(sent).toEqual([])
  })

  test('a page that does not fit is said before and refused after', async () => {
    library = 'x'.repeat(900_000)
    expect(await (await call('grande', '/versions/1/check')).json()).toEqual({
      missing: [],
      tooLarge: true,
    })
    const refused = await call('grande', '', confirm())

    expect(refused.status).toBe(413)
    expect(await refused.json()).toMatchObject({ error: { code: 'pages_size' } })
    expect(sent).toEqual([])
  })

  test('only the Bot’s owner, in the app, reaches a version that exists', async () => {
    expect((await call('painel', '/versions/2/check')).status).toBe(404)
    expect((await call('painel', '/versions/x/check')).status).toBe(400)
    signedIn = undefined
    expect((await call('painel', '/versions/1/check')).status).toBe(403)
    signedIn = 'signed-in-app'
    caller = '64b5f1c2e4b0a1d2c3e4ffff'
    expect((await call('painel', '/versions/1/check')).status).toBe(404)
    expect((await call('painel', '', confirm())).status).toBe(404)
    expect(asked).toEqual([])
    expect(sent).toEqual([])
  })

  test('a file in the trash is not published', async () => {
    await storageFiles().updateMany({ teamId: TEAM }, { $set: { trashedAt: new Date() } })
    expect((await call('painel', '/versions/1/check')).status).toBe(404)
    expect((await call('painel', '', confirm())).status).toBe(404)
    expect(sent).toEqual([])
  })
})
