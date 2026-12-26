import { mkdtemp, rm } from 'node:fs/promises'
import { tmpdir } from 'node:os'
import { join } from 'node:path'

import { afterAll, beforeAll, describe, expect, test } from 'bun:test'

import { closeDb, connectDb } from '@/lib/db'
import { useAgentDb } from '@/lib/test/doubles/agent-db'

import { LocalDiskProvider } from '../bot-storage/providers/local'
import { storageFiles, storageSpaces, storageUsage } from '../bot-storage/store'
import { trashFile } from '../bot-storage/trash'

import { handPrototype } from './hand'
import { keepPrototype, openFiles, savePrototype } from './save'
import { prototypes } from './store'

import type { BotStorageContext } from '../bot-storage/files'
import type { AgentConversation } from '@/lib/agent/db'
import type { PreviewToolContext } from '@/lib/claude-code-preview/preview-tool-context'

const TEAM = `team${crypto.randomUUID().slice(0, 8)}`
const OWNER = `owner-${crypto.randomUUID()}`
const BOT = `bot-${crypto.randomUUID()}`
const PLAIN = `plain-${crypto.randomUUID()}`
const conversations: Record<string, AgentConversation> = {
  [BOT]: { sessionId: BOT, userId: OWNER, teamId: TEAM, avatar: 'a' } as AgentConversation,
  [PLAIN]: { sessionId: PLAIN, userId: OWNER, teamId: TEAM } as AgentConversation,
}
const bot = { teamId: TEAM, sessionId: BOT, userId: OWNER }
let root = ''
let storage: BotStorageContext

useAgentDb({
  getConversationBySessionId: (id: string) => Promise.resolve(conversations[id] ?? null),
})

const page = (n: number, artifactId = 'painel') => ({
  artifactId,
  title: 'Prioridades: trimestre',
  content: `<h1>${String(n)}</h1>`,
})
const keep = (sessionId: string, userId = OWNER, context = () => storage) =>
  keepPrototype(
    { userId, conversationOwnerUserId: OWNER, teamId: TEAM, sessionId } as PreviewToolContext,
    page(1, 'tool'),
    { enabled: () => true, context },
  )

describe.skipIf(!process.env.TEST_MONGODB_URI)('prototypes in the Bot’s Drive', () => {
  beforeAll(async () => {
    await connectDb()
    root = await mkdtemp(join(tmpdir(), 'prototypes-'))
    storage = { provider: new LocalDiskProvider(root), maxFileBytes: 4_000_000, trashDays: 30 }
  })
  afterAll(async () => {
    await prototypes().deleteMany({ teamId: TEAM })
    await storageFiles().deleteMany({ teamId: TEAM })
    await storageSpaces().deleteMany({ teamId: TEAM })
    await storageUsage().deleteOne({ _id: OWNER })
    await closeDb()
    await rm(root, { recursive: true, force: true })
  })

  test('each new page is a file of its own, and the same page is saved once', async () => {
    const first = await savePrototype(storage, bot, page(1))
    const again = await savePrototype(storage, bot, page(1))
    const second = await savePrototype(storage, bot, page(2))

    expect([first.version, again.version, second.version]).toEqual([1, 1, 2])
    const files = await storageFiles().find({ teamId: TEAM }).sort({ name: 1 }).toArray()

    expect(files.map(({ folder, name, contentType }) => [folder, name, contentType])).toEqual([
      ['artifacts/Prioridades trimestre', 'Prioridades trimestre v1.html', 'text/html'],
      ['artifacts/Prioridades trimestre', 'Prioridades trimestre v2.html', 'text/html'],
    ])
  })

  test('saves at the same time keep every version, and another page gets its own folder', async () => {
    const saved = await Promise.all([3, 4, 5].map((n) => savePrototype(storage, bot, page(n, 'x'))))
    const line = await prototypes().findOne({ botId: BOT, artifactId: 'x' })

    expect(saved.map((v) => v.version).sort((a, b) => a - b)).toEqual([1, 2, 3])
    expect(line?.versions.map((v) => v.version)).toEqual([1, 2, 3])
    expect(line?.folder).toBe('artifacts/Prioridades trimestre (2)')
  })

  test('A/A/B/A keeps two distinct files for A and no duplicate for the immediate repeat', async () => {
    const save = (n: number) => savePrototype(storage, bot, page(n, 'repeat'))
    const first = await save(1)
    const duplicate = await save(1)
    const changed = await save(2)
    const returned = await save(1)

    expect([first.version, duplicate.version, changed.version, returned.version]).toEqual([
      1, 1, 2, 3,
    ])
    expect(duplicate.fileId).toBe(first.fileId)
    expect(returned.fileId).not.toBe(first.fileId)
    expect(returned.sha256).toBe(first.sha256)
  })

  test('a version in the trash is not open, and saving the page again brings a new one', async () => {
    const version = await savePrototype(storage, bot, page(1, 'trash'))
    const file = await storageFiles().findOne({ _id: version.fileId })

    await trashFile(storage, file!)
    expect((await openFiles([version])).size).toBe(0)
    expect((await savePrototype(storage, bot, page(1, 'trash'))).version).toBe(2)
  })

  test('another Bot goes on with the newest version, and the line keeps its id and what is online', async () => {
    const other = { ...bot, sessionId: `other-${crypto.randomUUID()}` }
    const online = { pageId: 'p1', pageVersion: 3, version: 1 }

    await savePrototype(storage, bot, page(1, 'hand'))
    const newest = await savePrototype(storage, bot, page(2, 'hand'))

    await savePrototype(storage, other, page(9, 'hand'))
    const before = await prototypes().findOneAndUpdate(
      { botId: BOT, artifactId: 'hand' },
      { $set: { online } },
    )
    const handed = await handPrototype(storage, bot, other, 'hand')
    const line = await prototypes().findOne({ _id: before!._id })
    const copy = await storageFiles().findOne({ _id: handed.fileId })
    const space = await storageSpaces().findOne({ ref: other.sessionId })

    expect(handed.artifactId).toBe('hand-2')
    expect(line).toMatchObject({ botId: other.sessionId, artifactId: 'hand-2', online, last: 2 })
    expect(line?.versions.map((v) => [v.version, v.fileId])).toEqual([[2, handed.fileId]])
    expect(copy).toMatchObject({ spaceId: space!._id, sha256: newest.sha256, folder: line!.folder })
    expect((await openFiles([newest])).size).toBe(1)
    expect((await savePrototype(storage, other, page(3, 'hand-2'))).version).toBe(3)
    await expect(handPrototype(storage, bot, other, 'hand')).rejects.toThrow('File not found')
  })

  test('only a turn of the Bot’s owner saves, and a failure is said without breaking the turn', async () => {
    expect(await keep(PLAIN)).toBeUndefined()
    expect(await keep(BOT, 'someone-else')).toBeUndefined()
    const full = () => ({ ...storage, maxFileBytes: 1 })

    expect((await keep(BOT, OWNER, full))?.result).toContain('could not be saved')
    expect(await keep(BOT)).toEqual({
      botId: BOT,
      version: 2,
      fileId: expect.any(String),
      result: 'Saved in your Drive as version 2.',
    })
  })
})
