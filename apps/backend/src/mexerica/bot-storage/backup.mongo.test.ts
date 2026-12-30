// Modified by Guilherme Vasques Ltda for Mexerica. See NOTICE.
import '@/routes/agent'

import { mkdtemp, rm } from 'node:fs/promises'
import { tmpdir } from 'node:os'
import { join } from 'node:path'

import { afterAll, beforeAll, describe, expect, test } from 'bun:test'
import { Hono } from 'hono'
import { ObjectId } from 'mongodb'

import { readBotBundle } from '@/lib/agent/bot-import/archive'
import { agentConversations, agentMessages } from '@/lib/agent/db/shared'
import { agentMemories } from '@/lib/agent/memory-native/store/shared'
import { agentTriggers } from '@/lib/agent/trigger-db'
import { closeDb, connectDb } from '@/lib/db'
import { errorHandler } from '@/lib/errors'
import { useAgentDb } from '@/lib/test/doubles/agent-db'
import { useIdentity } from '@/lib/test/doubles/identity'
import { requireAuth } from '@/middleware/auth'

import { EXPORT_MAX_BYTES, copySlot, exportCap } from './backup-routes'
import { LocalDiskProvider } from './providers/local'
import { createBotStorageObjectRoutes, createBotStorageRoutes } from './routes'
import { storageFiles, storageSpaces, storageUsage } from './store'

import type { BotStorageRouteDeps } from './routes'
import type { AgentConversation } from '@/lib/agent/db'

const mongoEnabled = Boolean(process.env.TEST_MONGODB_URI)
const OWNER = `64b5f1c2e4b0a1d2c3e4${crypto.randomUUID().slice(0, 4)}`
const TEAM = `team${crypto.randomUUID().slice(0, 8)}`
const BOT = `bot-${crypto.randomUUID()}`
const GROUP = `group-${crypto.randomUUID()}`
const HIDDEN = `group-${crypto.randomUUID()}`
const WEBHOOK_SECRET = 'whsec_9f8e7d6c5b4a39281706f5e4d3c2b1a0'
const TOKEN = 'ghp_A1b2C3d4E5f6G7h8I9j0K1l2M3n4O5p6Q7r8'
// Short secrets whose mask is longer than they are: a text near a limit no longer fits once masked.
const GROWS = 'password: hunter2'
let root = ''
let limit = 1_000_000
let maxFileBytes = 1_000_000

const bot = {
  sessionId: BOT,
  userId: OWNER,
  teamId: TEAM,
  avatar: 'a',
  title: 'Ajudante de Vendas',
  instructions: `Responda curto. Use o token ${TOKEN} se precisar.`,
} as AgentConversation
const conversations: Record<string, AgentConversation> = {
  [BOT]: bot,
  [GROUP]: {
    sessionId: GROUP,
    teamId: TEAM,
    userId: OWNER,
    title: 'Vendas',
    kind: 'channel',
  } as AgentConversation,
}

let agentRun = false

useIdentity({
  authenticateToken: async () => ({
    user: { id: OWNER },
    ...(agentRun ? { agentRun: true } : { sessionId: 'sign-in' }),
  }),
})
useAgentDb({
  getReadableConversation: async (sessionId: string) => conversations[sessionId] ?? null,
})

const deps = (): Partial<BotStorageRouteDeps> => ({
  settings: () => ({
    enabled: true,
    shared: false,
    dir: root,
    maxFileBytes,
    trashDays: 1,
    concurrentUploads: 2,
    s3: false,
    s3Endpoints: [],
    encryptionKeyId: 'v1',
    managed: null,
    freeBytes: limit,
    alertBytes: null,
  }),
  context: () => ({
    provider: new LocalDiskProvider(root),
    limit: () => Promise.resolve(limit),
    maxFileBytes,
    trashDays: 1,
    now: () => new Date(),
  }),
})
const app = new Hono()
  .route('/mexerica-storage', createBotStorageObjectRoutes(deps()))
  .route('/agent', new Hono().use('*', requireAuth).route('/', createBotStorageRoutes(deps())))
  .onError(errorHandler)

const post = (path: string, body: unknown = {}) =>
  app.request(`/agent/bots/${BOT}/mexerica-storage/${path}`, {
    method: 'POST',
    headers: { Authorization: 'Bearer test-token', 'content-type': 'application/json' },
    body: JSON.stringify(body),
  })

async function bytesOf(fileId: string) {
  const file = (await storageFiles().findOne({ _id: fileId }))!
  const stored = (await new LocalDiskProvider(root).read(file.objectKey))!

  return { file, bytes: new Uint8Array(await new Response(stored.body).arrayBuffer()) }
}

const stored = () => storageFiles().countDocuments({ teamId: TEAM })

describe.skipIf(!mongoEnabled)('a copy of a bot and of its conversations', () => {
  const now = new Date()

  beforeAll(async () => {
    await connectDb()
    root = await mkdtemp(join(tmpdir(), 'bot-storage-backup-'))
    await agentMemories().insertMany([
      ...[
        { forgottenAt: now },
        { validUntil: new Date(1) },
        { feedback: 'wrong' },
        { teamId: 'foreign' },
      ].map((patch) => ({
        _id: new ObjectId(),
        scope: 'personal',
        ownerUserId: OWNER,
        teamId: TEAM,
        type: 'fact',
        text: 'Fora do escopo de exportação',
        categories: [],
        source: 'save_memory',
        conversationId: null,
        restrictedToSessionId: BOT,
        createdAt: now,
        ...patch,
      })),
      {
        _id: new ObjectId(),
        scope: 'personal',
        ownerUserId: OWNER,
        teamId: TEAM,
        type: 'fact',
        text: 'O cliente prefere boleto',
        hybridVector: { model: 'test', hash: 'test', data: 'vector-sentinel' },
        categories: [],
        source: 'save_memory',
        conversationId: null,
        restrictedToSessionId: BOT,
        createdAt: now,
      },
      {
        _id: new ObjectId(),
        scope: 'personal',
        ownerUserId: OWNER,
        teamId: TEAM,
        type: 'fact',
        text: `A chave do CRM é ${TOKEN}`,
        categories: [],
        source: 'save_memory',
        conversationId: null,
        restrictedToSessionId: BOT,
        createdAt: new Date(now.getTime() + 1),
      },
      {
        _id: new ObjectId(),
        scope: 'personal',
        ownerUserId: OWNER,
        teamId: TEAM,
        type: 'fact',
        text: 'De outro bot',
        categories: [],
        source: 'save_memory',
        conversationId: null,
        restrictedToSessionId: GROUP,
        createdAt: now,
      },
      {
        _id: new ObjectId(),
        scope: 'personal',
        ownerUserId: OWNER,
        teamId: TEAM,
        type: 'fact',
        text: `${'m'.repeat(490 - GROWS.length)} ${GROWS}`,
        categories: [],
        source: 'save_memory',
        conversationId: null,
        restrictedToSessionId: BOT,
        createdAt: new Date(now.getTime() + 2),
      },
    ] as never)
    await agentTriggers().insertMany([
      {
        _id: new ObjectId(),
        userId: OWNER,
        teamId: TEAM,
        targetSessionId: BOT,
        name: 'Resumo diário',
        triggerType: 'cron',
        cronExpression: '0 9 * * *',
        timeZone: 'America/Sao_Paulo',
        messageTemplate: 'Resuma as vendas de ontem',
        enabled: true,
        createdAt: now,
        updatedAt: now,
      },
      {
        _id: new ObjectId(),
        userId: OWNER,
        teamId: TEAM,
        targetSessionId: BOT,
        name: 'Pedido novo',
        triggerType: 'webhook',
        webhookSecret: WEBHOOK_SECRET,
        messageTemplate: 'Chegou um pedido',
        enabled: true,
        createdAt: new Date(now.getTime() + 1),
        updatedAt: now,
      },
      {
        _id: new ObjectId(),
        userId: OWNER,
        teamId: TEAM,
        targetSessionId: BOT,
        name: 'Relatório longo',
        triggerType: 'cron',
        cronExpression: '0 18 * * *',
        messageTemplate: `${'r'.repeat(7990 - GROWS.length)} ${GROWS}`,
        enabled: true,
        createdAt: new Date(now.getTime() + 2),
        updatedAt: now,
      },
    ] as never)
    await agentConversations().insertMany([
      { sessionId: BOT, teamId: TEAM, userId: OWNER, createdAt: now },
      {
        sessionId: GROUP,
        teamId: TEAM,
        agentSessionIds: [BOT],
        createdAt: new Date(now.getTime() + 1),
      },
      {
        sessionId: HIDDEN,
        teamId: TEAM,
        agentSessionIds: [BOT],
        createdAt: new Date(now.getTime() + 2),
      },
    ] as never)
    const message = (sessionId: string, index: number, parts: unknown[], metadata?: unknown) => ({
      sessionId,
      userId: OWNER,
      messageId: `${sessionId}-${index}`,
      index,
      role: 'user',
      parts,
      createdAt: now,
      ...(metadata ? { metadata } : {}),
    })

    await agentMessages().insertMany([
      message(BOT, 0, [{ type: 'text', text: 'Oi, bot' }]),
      // A message with metadata but no sender, as an older or a system one may have.
      message(BOT, 1, [{ type: 'text', text: `Guarde a chave ${TOKEN}` }], { sentAt: now }),
      message(GROUP, 0, [
        { type: 'text', text: 'Segue a planilha' },
        {
          type: 'file',
          filename: 'vendas.xlsx',
          mediaType: 'application/vnd.ms-excel',
          url: 'https://files.example.test/signed?token=abc',
        },
      ]),
      message(HIDDEN, 0, [{ type: 'text', text: 'Conversa que a pessoa não lê' }]),
      // Kept under someone else, as the history never shows it in this conversation.
      { ...message(BOT, 2, [{ type: 'text', text: 'Cópia de outra pessoa' }]), userId: 'outra' },
    ] as never)
  })

  afterAll(async () => {
    await agentMemories().deleteMany({ teamId: TEAM })
    await agentTriggers().deleteMany({ teamId: TEAM })
    await agentConversations().deleteMany({ teamId: TEAM })
    await agentMessages().deleteMany({ sessionId: { $in: [BOT, GROUP, HIDDEN] } })
    await storageFiles().deleteMany({ teamId: TEAM })
    await storageSpaces().deleteMany({ teamId: TEAM })
    await storageUsage().deleteOne({ _id: OWNER })
    await closeDb()
    await rm(root, { recursive: true, force: true })
  })

  test('the backup lands in backups/, counts in the quota and goes back in through the import', async () => {
    const response = await post('backup')

    expect(response.status).toBe(200)
    const { file } = (await response.json()) as { file: { id: string } }
    const { file: row, bytes } = await bytesOf(file.id)

    expect(row).toMatchObject({
      folder: 'backups',
      origin: { kind: 'backup' },
      size: bytes.byteLength,
    })
    expect((await storageUsage().findOne({ _id: OWNER }))?.bytes).toBe(bytes.byteLength)
    // The import itself refuses a bundle that carries a secret: reading it back is the proof.
    const archive = await readBotBundle(bytes)
    const [copy] = archive.manifest.bots

    expect(archive.manifest.source).toMatchObject({ application: 'mexerica-backup' })
    expect(copy).toMatchObject({ name: 'Ajudante de Vendas' })
    expect(copy!.memories).toHaveLength(2)
    expect(copy!.memories[0]).toBe('O cliente prefere boleto')
    expect(JSON.stringify(archive.manifest)).not.toContain('vector-sentinel')
    expect(copy!.schedules).toEqual([
      expect.objectContaining({
        name: 'Resumo diário',
        timeZone: 'America/Sao_Paulo',
        schedule: { kind: 'cron', expression: '0 9 * * *' },
      }),
    ])
    expect(copy!.manualTasks).toEqual([expect.objectContaining({ name: 'Pedido novo' })])
  })

  test('an item the mask pushes past a limit is left out, and the copy still goes', async () => {
    const response = await post('backup')

    expect(response.status).toBe(200)
    const { file, left } = (await response.json()) as {
      file: { id: string }
      left: { memories: number; routines: number }
    }
    const [copy] = (await readBotBundle((await bytesOf(file.id)).bytes)).manifest.bots

    expect(left).toMatchObject({ memories: 1, routines: 1 })
    expect(copy!.memories.some((memory) => memory.includes('mmm'))).toBe(false)
    expect(copy!.schedules.map((schedule) => schedule.name)).toEqual(['Resumo diário'])
  })

  test('no secret goes into the backup', async () => {
    const { file } = (await (await post('backup')).json()) as { file: { id: string } }
    const text = Buffer.from((await bytesOf(file.id)).bytes).toString('latin1')
    const manifest = JSON.stringify((await readBotBundle((await bytesOf(file.id)).bytes)).manifest)

    for (const secret of [TOKEN, WEBHOOK_SECRET, 'webhookSecret', 'De outro bot'])
      expect(manifest).not.toContain(secret)
    expect(text).not.toContain(TOKEN)
    expect(text).not.toContain(WEBHOOK_SECRET)
  })

  test('the export has only what the person can read, and names attachments without links', async () => {
    const response = await post('conversations/export')

    expect(response.status).toBe(200)
    const { file, conversations: count } = (await response.json()) as {
      file: { id: string }
      conversations: number
    }
    const { file: row, bytes } = await bytesOf(file.id)
    const text = Buffer.from(bytes).toString('utf8')
    const exported = JSON.parse(text) as {
      format: string
      conversations: { id: string; messages: { text: string; attachments?: unknown[] }[] }[]
    }

    expect(row).toMatchObject({ folder: 'conversas', origin: { kind: 'export' } })
    expect(count).toBe(2)
    expect(exported.format).toBe('mexerica-conversations')
    expect(exported.conversations.map((conversation) => conversation.id)).toEqual([BOT, GROUP])
    expect(exported.conversations[1]!.messages[0]).toMatchObject({
      text: 'Segue a planilha',
      attachments: [{ name: 'vendas.xlsx', mediaType: 'application/vnd.ms-excel' }],
    })
    expect(exported.conversations[0]!.messages[1]).not.toHaveProperty('author')
    expect(exported.conversations[0]!.messages[1]!.text).toContain('[REDACTED:')
    expect(text).not.toContain(TOKEN)
    expect(text).not.toContain('Conversa que a pessoa não lê')
    // The same messages the history shows: none kept under someone else.
    expect(text).not.toContain('Cópia de outra pessoa')
    expect(text).not.toContain('files.example.test')
  })

  test('only the person asks for them, never a bot run', async () => {
    agentRun = true
    try {
      for (const path of ['backup', 'conversations/export'])
        expect((await post(path)).status).toBe(403)
    } finally {
      agentRun = false
    }
  })

  test('the selected conversation is exported alone with its entire readable history', async () => {
    const history = Array.from({ length: 250 }, (_, n) => ({
      sessionId: GROUP,
      userId: OWNER,
      messageId: `${GROUP}-selection-${n}`,
      index: 100 + n,
      role: 'assistant',
      parts: [{ type: 'text', text: `Mensagem ${n}` }],
      createdAt: now,
    }))

    await agentMessages().insertMany(history as never)
    try {
      const response = await post('conversations/export', { conversationId: GROUP })

      expect(response.status).toBe(200)
      const {
        file,
        conversations: count,
        left,
      } = (await response.json()) as {
        file: { id: string }
        conversations: number
        left: { conversations: number; messages: number }
      }
      const { bytes } = await bytesOf(file.id)
      const exported = JSON.parse(Buffer.from(bytes).toString('utf8')) as {
        conversations: { id: string; messages: { id: string }[] }[]
      }

      expect(count).toBe(1)
      expect(left).toEqual({ conversations: 0, messages: 0 })
      expect(exported.conversations.map((row) => row.id)).toEqual([GROUP])
      expect(exported.conversations[0]!.messages.slice(-250).map((row) => row.id)).toEqual(
        history.map((row) => row.messageId),
      )
    } finally {
      await agentMessages().deleteMany({ sessionId: GROUP, index: { $gte: 100 } })
    }
  })

  test('one conversation the person cannot read is not found and writes no copy', async () => {
    const before = await stored()
    const response = await post('conversations/export', { conversationId: HIDDEN })

    expect(response.status).toBe(404)
    expect(await stored()).toBe(before)
  })

  test('past the file limit or the quota, it fails with a plain code and nothing is written', async () => {
    const before = await stored()
    const usage = (await storageUsage().findOne({ _id: OWNER }))?.bytes

    maxFileBytes = 64
    const big = await post('conversations/export')

    expect(big.status).toBe(413)
    expect(await big.json()).toMatchObject({ error: { code: 'storage_export_too_large' } })
    maxFileBytes = 1_000_000
    limit = usage ?? 0
    const full = await post('backup')

    expect(full.status).toBe(507)
    expect(await full.json()).toMatchObject({ error: { code: 'storage_quota_exceeded' } })
    limit = 1_000_000
    expect(await stored()).toBe(before)
    expect((await storageUsage().findOne({ _id: OWNER }))?.bytes).toBe(usage)
  })

  test('a copy past the cap stops reading there and says what it left out', async () => {
    await agentMessages().insertMany(
      Array.from({ length: 300 }, (_, n) => ({
        sessionId: BOT,
        userId: OWNER,
        messageId: `${BOT}-long-${n}`,
        index: 100 + n,
        role: 'assistant',
        parts: [{ type: 'text', text: 'x'.repeat(200) }],
        createdAt: now,
      })) as never,
    )
    maxFileBytes = 8 * 1024
    try {
      const response = await post('conversations/export')

      expect(response.status).toBe(200)
      const { file, left } = (await response.json()) as {
        file: { id: string; size: number }
        left: { conversations: number; messages: number }
      }
      const { bytes } = await bytesOf(file.id)
      const exported = JSON.parse(Buffer.from(bytes).toString('utf8')) as {
        conversations: { id: string; messages: unknown[] }[]
        left: typeof left
      }

      expect(bytes.byteLength).toBeLessThanOrEqual(8 * 1024)
      expect(left.conversations).toBe(1)
      expect(left.messages).toBeGreaterThan(250)
      expect(exported.left).toEqual(left)
      expect(exported.conversations.map((conversation) => conversation.id)).toEqual([BOT])
      expect(exported.conversations[0]!.messages.length + left.messages).toBe(302)
    } finally {
      maxFileBytes = 1_000_000
      await agentMessages().deleteMany({ sessionId: BOT, index: { $gte: 100 } })
    }
  })

  test('one copy per person and two on the server; past that, a plain 429', async () => {
    const mine = copySlot(OWNER)

    try {
      for (const path of ['backup', 'conversations/export']) {
        const response = await post(path)

        expect(response.status).toBe(429)
        expect(await response.json()).toMatchObject({ error: { code: 'storage_export_busy' } })
      }
    } finally {
      mine()
    }
    const others = [copySlot('ana'), copySlot('bia')]

    try {
      expect((await post('backup')).status).toBe(429)
    } finally {
      for (const release of others) release()
    }
    expect((await post('backup')).status).toBe(200)
  })
})

test('an export never writes more than its own bound, whatever a file may be', () => {
  const MiB = 1024 * 1024

  expect(EXPORT_MAX_BYTES).toBe(256 * MiB)
  expect(exportCap(5120 * MiB)).toBe(256 * MiB)
  expect(exportCap(100 * MiB)).toBe(100 * MiB)
})
