import '@/routes/agent'

import { mkdtemp, rm } from 'node:fs/promises'
import { tmpdir } from 'node:os'
import { join } from 'node:path'

import { afterAll, beforeAll, describe, expect, test } from 'bun:test'
import { Hono } from 'hono'

import { closeDb, connectDb } from '@/lib/db'
import { errorHandler } from '@/lib/errors'
import { useAgentDb } from '@/lib/test/doubles/agent-db'
import { useIdentity } from '@/lib/test/doubles/identity'
import { requireAuth } from '@/middleware/auth'

import { LocalDiskProvider } from '../bot-storage/providers/local'
import { createBotStorageObjectRoutes, createBotStorageRoutes } from '../bot-storage/routes'
import { storageFiles, storageSpaces, storageUsage } from '../bot-storage/store'
import { signStorageTicket } from '../bot-storage/ticket'

import { prototypes } from './store'

import type { BotStorageRouteDeps } from '../bot-storage/routes'
import type { AgentConversation } from '@/lib/agent/db'

const OWNER = `64b5f1c2e4b0a1d2c3e4${crypto.randomUUID().slice(0, 4)}`
const TEAM = `team${crypto.randomUUID().slice(0, 8)}`
const BOT = `bot-${crypto.randomUUID()}`
const ARCHIVED = `archived-${crypto.randomUUID()}`
const PAGE = '<h1>Oi</h1><script>document.title="ok"</script>'
let archived = false
let root = ''
let caller = OWNER
let retired = true
let signedIn: string | undefined = 'signed-in-app'

useIdentity({
  authenticateToken: async () => ({ user: { id: caller }, sessionId: signedIn }),
  getTeamMembership: async () => ({ role: 'EDITOR' }),
})
useAgentDb({
  getReadableConversation: async (sessionId: string) =>
    sessionId === BOT || sessionId === ARCHIVED
      ? ({
          sessionId,
          userId: OWNER,
          teamId: TEAM,
          avatar: 'a',
          archivedAt: (sessionId === ARCHIVED ? retired : archived) ? new Date() : undefined,
        } as AgentConversation)
      : null,
})

const deps: Partial<BotStorageRouteDeps> = {
  settings: () => ({
    enabled: true,
    shared: false,
    dir: root,
    maxFileBytes: 4096,
    trashDays: 1,
    concurrentUploads: 2,
    s3: false,
    s3Endpoints: [],
    encryptionKeyId: 'v1',
    managed: null,
    freeBytes: 1_000_000,
    alertBytes: null,
  }),
  context: () => ({ provider: new LocalDiskProvider(root), maxFileBytes: 4096, trashDays: 1 }),
}
const app = new Hono()
  .route('/mexerica-storage', createBotStorageObjectRoutes(deps))
  .route('/agent', new Hono().use('*', requireAuth).route('/', createBotStorageRoutes(deps)))
  .onError(errorHandler)
const call = (rest: string, body?: unknown, bot = BOT) =>
  app.request(`/agent/bots/${bot}/mexerica-storage/prototypes${rest}`, {
    method: body === undefined ? 'GET' : 'POST',
    headers: { Authorization: 'Bearer test-token', 'content-type': 'application/json' },
    ...(body === undefined ? {} : { body: JSON.stringify(body) }),
  })

describe.skipIf(!process.env.TEST_MONGODB_URI)('the pages of a Bot, over HTTP', () => {
  beforeAll(async () => {
    await connectDb()
    root = await mkdtemp(join(tmpdir(), 'prototype-routes-'))
  })
  afterAll(async () => {
    await prototypes().deleteMany({ teamId: TEAM })
    await storageFiles().deleteMany({ teamId: TEAM })
    await storageSpaces().deleteMany({ teamId: TEAM })
    await storageUsage().deleteOne({ _id: OWNER })
    await closeDb()
    await rm(root, { recursive: true, force: true })
  })

  test('a saved page opens in a browser on an origin of its own', async () => {
    const saved = await call('', { artifactId: 'painel', title: 'Painel', content: PAGE })

    expect(saved.status).toBe(201)
    const { url } = (await (await call('/painel/versions/1/link')).json()) as { url: string }
    const page = await app.request(new URL(url).pathname)
    const policy = page.headers.get('content-security-policy') ?? ''

    expect(await page.text()).toBe(PAGE)
    expect(page.headers.get('content-type')).toBe('text/html; charset=utf-8')
    expect(page.headers.get('content-disposition')).toBe('inline')
    expect(policy).toContain('sandbox allow-scripts')
    expect(policy).not.toContain('allow-same-origin')
    expect(policy).toContain("connect-src 'none'")
  })

  test('only an active Bot offers comments on the exact file', async () => {
    const versions = async () =>
      (await (await call('/painel')).json()) as {
        versions: { canComment: boolean; fileId: string }[]
      }
    const file = (await versions()).versions[0]!

    expect(file.canComment).toBe(true)
    archived = true
    try {
      expect((await versions()).versions[0]).toMatchObject({
        fileId: file.fileId,
        canComment: false,
      })
    } finally {
      archived = false
    }
  })

  test('a download link of the same file still never renders', async () => {
    const line = await prototypes().findOne({ teamId: TEAM, artifactId: 'painel' })
    const { ticket } = signStorageTicket(line!.versions[0]!.fileId, 'get')
    const file = await app.request(`/mexerica-storage/objects/${ticket}`)

    expect(file.headers.get('content-type')).toBe('application/octet-stream')
    expect(file.headers.get('content-disposition')).toStartWith('attachment')
  })

  test('a version that is not there, and anyone but the owner, gets a plain not found', async () => {
    expect((await call('/painel/versions/2/link')).status).toBe(404)
    caller = '64b5f1c2e4b0a1d2c3e4ffff'
    expect((await call('/painel')).status).toBe(404)
    expect((await call('/painel/versions/1/link')).status).toBe(404)
    caller = OWNER
  })

  test('only its owner, in the app, hands a page, and only from an archived Bot to an active one', async () => {
    const hand = (botId: string, from = ARCHIVED) => call('/plano/hand', { botId }, from)

    expect(
      (await call('', { artifactId: 'plano', title: 'Plano', content: PAGE }, ARCHIVED)).status,
    ).toBe(201)
    expect((await hand('unknown')).status).toBe(404)
    expect((await hand(ARCHIVED)).status).toBe(409)
    caller = '64b5f1c2e4b0a1d2c3e4ffff'
    expect((await hand(BOT)).status).toBe(404)
    caller = OWNER
    signedIn = undefined
    expect((await hand(BOT)).status).toBe(403)
    signedIn = 'signed-in-app'
    retired = false
    expect((await hand(BOT)).status).toBe(409)
    retired = true
    expect((await hand(BOT)).status).toBe(200)
    expect((await call('/plano/versions/1/link')).status).toBe(200)
  })

  test('a token that is not the person in the app gets no link', async () => {
    signedIn = undefined
    expect((await call('/painel/versions/1/link')).status).toBe(403)
    signedIn = 'signed-in-app'
  })
})
