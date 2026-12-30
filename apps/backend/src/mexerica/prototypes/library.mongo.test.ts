import '@/routes/agent'

import { randomBytes, randomUUID } from 'node:crypto'
import { mkdtemp, rm } from 'node:fs/promises'
import { tmpdir } from 'node:os'
import { join } from 'node:path'

import { afterAll, beforeAll, describe, expect, test } from 'bun:test'
import { Hono } from 'hono'

import { agentConversations } from '@/lib/agent/db'
import { closeDb, connectDb } from '@/lib/db'
import { errorHandler } from '@/lib/errors'
import { useIdentity } from '@/lib/test/doubles/identity'
import { requireAuth } from '@/middleware/auth'

import { LocalDiskProvider } from '../bot-storage/providers/local'
import { createBotStorageObjectRoutes, createBotStorageRoutes } from '../bot-storage/routes'
import { storageFiles, storageSpaces, storageUsage } from '../bot-storage/store'

import { savePrototype } from './save'
import { prototypes } from './store'

import type { BotStorageRouteDeps } from '../bot-storage/routes'
import type { AgentConversation } from '@/lib/agent/db'

const objectId = () => randomBytes(12).toString('hex')
const OWNER = objectId()
const TEAM = objectId()
const OTHER_TEAM = objectId()
const OTHER_OWNER = objectId()
const BOT = randomUUID()
const OTHER_BOT = randomUUID()
const TEAMMATE_BOT = randomUUID()
const ARCHIVED_BOT = randomUUID()
const DELETED_BOT = randomUUID()
const teams = [TEAM, OTHER_TEAM]
const memberships = new Set(teams)
const PAGE = '<p>Version one</p>'
let root = ''
let session: string | undefined = 'signed-in-app'
let enabled = true

useIdentity({
  authenticateToken: async () => ({ user: { id: OWNER }, sessionId: session }),
  getTeamMembership: async (_userId: string, teamId: string) =>
    memberships.has(teamId) ? { role: 'ADMINISTRATOR' } : null,
})

const context = () => ({ provider: new LocalDiskProvider(root), maxFileBytes: 4096, trashDays: 1 })
const deps: Partial<BotStorageRouteDeps> = {
  settings: () => ({
    enabled: true,
    pageLibrary: enabled,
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
  context,
}
const app = new Hono()
  .route('/mexerica-storage', createBotStorageObjectRoutes(deps))
  .route('/agent', new Hono().use('*', requireAuth).route('/', createBotStorageRoutes(deps)))
  .onError(errorHandler)
const request = (path: string) =>
  app.request(path, { headers: { Authorization: 'Bearer test-token' } })
const library = (teamId?: string, after?: string) => {
  const query = new URLSearchParams()

  if (teamId) query.set('teamId', teamId)
  if (after) query.set('after', after)

  return request(`/agent/mexerica-storage/prototypes?${query.toString()}`)
}

const save = (
  sessionId: string,
  artifactId: string,
  content = PAGE,
  teamId = TEAM,
  userId = OWNER,
) =>
  savePrototype(
    context(),
    { sessionId, teamId, userId },
    { artifactId, title: artifactId, content },
  )

function agent(
  sessionId: string,
  teamId = TEAM,
  userId = OWNER,
  overrides: Partial<AgentConversation> = {},
): AgentConversation {
  return {
    sessionId,
    teamId,
    userId,
    title: 'Agente de criação',
    avatar: 'a',
    firstMessage: '',
    messageCount: 0,
    createdAt: new Date(),
    lastActiveAt: new Date(),
    ...overrides,
  }
}

type PageAnswer = {
  pages: {
    teamId: string
    botId: string
    artifactId: string
    agentName: string
    title: string
    version: number
    fileId: string
    sha256: string
    createdAt: string
    canComment: boolean
  }[]
  next?: string
}

describe.skipIf(!process.env.TEST_MONGODB_URI)('private page library over HTTP', () => {
  beforeAll(async () => {
    await connectDb()
    root = await mkdtemp(join(tmpdir(), 'prototype-library-'))
    await agentConversations().insertMany([
      agent(BOT),
      agent(OTHER_BOT, OTHER_TEAM),
      agent(TEAMMATE_BOT, TEAM, OTHER_OWNER, { public: true }),
      agent(ARCHIVED_BOT, TEAM, OWNER, { archivedAt: new Date() }),
    ])
  })

  afterAll(async () => {
    const filter = { teamId: { $in: teams } }

    await agentConversations().deleteMany(filter)
    await prototypes().deleteMany(filter)
    await storageFiles().deleteMany(filter)
    await storageSpaces().deleteMany(filter)
    await storageUsage().deleteMany({ _id: { $in: [OWNER, OTHER_OWNER] } })
    await closeDb()
    await rm(root, { recursive: true, force: true })
  })

  test('returns the latest available revision only for the owner in the requested team', async () => {
    const first = await save(BOT, 'painel')
    const newest = await save(BOT, 'painel', '<p>Version two</p>')

    await storageFiles().updateOne({ _id: newest.fileId }, { $set: { trashedAt: new Date() } })
    await save(BOT, 'apagada')
    await prototypes().updateOne(
      { botId: BOT, artifactId: 'apagada' },
      { $set: { erasingAccountSpaces: ['erasing'] } },
    )
    await save(BOT, 'retirando')
    await prototypes().updateOne(
      { botId: BOT, artifactId: 'retirando' },
      {
        $set: {
          deletingPage: {
            id: 'deleting-page',
            slug: 'retirando',
            title: 'retirando',
            source: '',
            bytes: 4,
            visibility: 'link',
            updated: 0,
            version: 1,
          },
        },
      },
    )
    await save(OTHER_BOT, 'outra-equipe', PAGE, OTHER_TEAM)
    await save(TEAMMATE_BOT, 'colega', PAGE, TEAM, OTHER_OWNER)
    await save(DELETED_BOT, 'sem-agente')
    const archived = await save(ARCHIVED_BOT, 'arquivada')

    const response = await library(TEAM)

    expect(response.status).toBe(200)
    expect(response.headers.get('Cache-Control')).toBe('private, no-store')
    const { pages } = (await response.json()) as PageAnswer

    expect(pages).toHaveLength(2)
    expect(pages.find((page) => page.artifactId === 'painel')).toEqual({
      teamId: TEAM,
      botId: BOT,
      artifactId: 'painel',
      agentName: 'Agente de criação',
      title: 'painel',
      version: 1,
      fileId: first.fileId,
      sha256: first.sha256,
      createdAt: first.createdAt.toISOString(),
      canComment: true,
    })
    expect(pages.find((page) => page.artifactId === 'arquivada')).toMatchObject({
      fileId: archived.fileId,
      canComment: false,
    })
    expect(
      ((await (await library(OTHER_TEAM)).json()) as PageAnswer).pages.map((p) => p.artifactId),
    ).toEqual(['outra-equipe'])

    const link = (fileId: string) =>
      request(
        `/agent/bots/${BOT}/mexerica-storage/prototypes/painel/versions/1/link?teamId=${TEAM}&fileId=${fileId}`,
      )

    expect((await link(newest.fileId)).status).toBe(404)
    const { url } = (await (await link(first.fileId)).json()) as { url: string }

    expect(await (await app.request(new URL(url).pathname)).text()).toBe(PAGE)
    memberships.delete(TEAM)
    try {
      expect((await library(TEAM)).status).toBe(404)
      expect((await link(first.fileId)).status).toBe(404)
    } finally {
      memberships.add(TEAM)
    }
  })

  test('refuses a missing team, an unsigned session and a disabled gallery', async () => {
    expect((await library()).status).toBe(404)
    expect((await library(TEAM, 'bad-cursor')).status).toBe(400)
    session = undefined
    try {
      expect((await library(TEAM)).status).toBe(403)
    } finally {
      session = 'signed-in-app'
    }
    enabled = false
    try {
      expect((await library(TEAM)).status).toBe(404)
      expect(
        await (await request('/agent/mexerica-storage/capabilities')).json(),
      ).not.toHaveProperty('botPageLibrary')
    } finally {
      enabled = true
    }
  })

  test('paginates without skipping rows that share a timestamp', async () => {
    const saved = await save(BOT, 'paginacao')
    const line = (await prototypes().findOne({ botId: BOT, artifactId: 'paginacao' }))!
    const at = new Date()

    await prototypes().insertMany(
      Array.from({ length: 41 }, (_, i) => ({
        ...line,
        _id: randomUUID(),
        artifactId: `pagina-${String(i)}`,
        folder: `artifacts/pagina-${String(i)}`,
        updatedAt: at,
        versions: [saved],
      })),
    )
    const first = (await (await library(TEAM)).json()) as PageAnswer
    const second = (await (await library(TEAM, first.next)).json()) as PageAnswer

    expect(first.next).toBeString()
    expect(first.pages).toHaveLength(40)
    expect(second.next).toBeUndefined()
    const artifacts = [...first.pages, ...second.pages].map((page) => page.artifactId)

    expect(new Set(artifacts).size).toBe(artifacts.length)
    expect(artifacts.filter((id) => id.startsWith('pagina-'))).toHaveLength(41)
  })
})
