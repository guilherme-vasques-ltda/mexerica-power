import { mkdtemp, rm } from 'node:fs/promises'
import { tmpdir } from 'node:os'
import { join } from 'node:path'

import { afterAll, beforeAll, describe, expect, test } from 'bun:test'

import { closeDb, connectDb } from '@/lib/db'
import { useAgentDb } from '@/lib/test/doubles/agent-db'

import { confirmDeletion, dismissDeletion, openDeletions } from './deletions'
import { botSpace } from './files'
import { LocalDiskProvider } from './providers/local'
import { storageDeletions, storageFiles, storageSpaces, storageUsage } from './store'
import { botStorageToolModule } from './tools'

import type { BotStorageContext } from './files'
import type { AgentConversation } from '@/lib/agent/db'
import type { PreviewToolContext } from '@/lib/claude-code-preview/preview-tool-context'
import type { ToolResult } from '@/lib/mcp/protocol'

const mongoEnabled = Boolean(process.env.TEST_MONGODB_URI)
const TEAM = `team${crypto.randomUUID().slice(0, 8)}`
const OWNER = `owner-${crypto.randomUUID()}`
const OTHER = `other-${crypto.randomUUID()}`
const BOT = `bot-${crypto.randomUUID()}`
const CHAT = `chat-${crypto.randomUUID()}`
const PLAIN = `plain-${crypto.randomUUID()}`
const conversations: Record<string, AgentConversation> = {
  [BOT]: { sessionId: BOT, userId: OWNER, teamId: TEAM, avatar: 'a' } as AgentConversation,
  [CHAT]: {
    sessionId: CHAT,
    userId: OWNER,
    teamId: TEAM,
    kind: 'channel',
    agentSessionIds: [BOT],
    participantIds: [OWNER],
  } as AgentConversation,
  [PLAIN]: { sessionId: PLAIN, userId: OWNER, teamId: TEAM } as AgentConversation,
}
let root = ''
let storage: BotStorageContext

useAgentDb({
  getConversationBySessionId: (id: string) => Promise.resolve(conversations[id] ?? null),
})

const ctxFor = (sessionId: string, userId = OWNER) =>
  ({ userId, teamId: TEAM, sessionId, locale: 'pt-BR' }) as PreviewToolContext

async function toolsFor(sessionId: string, userId = OWNER, enabled = true) {
  const module = await botStorageToolModule(ctxFor(sessionId, userId), {
    enabled: () => enabled,
    context: () => storage,
  })

  return {
    names: module.definitions.map((d) => (d as { name: string }).name),
    run: module.handlers(ctxFor(sessionId, userId)),
  }
}

const data = (result: ToolResult) => result.structuredContent as Record<string, unknown>

describe.skipIf(!mongoEnabled)('the bot’s file tools', () => {
  beforeAll(async () => {
    await connectDb()
    root = await mkdtemp(join(tmpdir(), 'bot-storage-tools-'))
    storage = {
      provider: new LocalDiskProvider(root),
      maxFileBytes: 4 * 1024 * 1024,
      trashDays: 30,
    }
  })

  afterAll(async () => {
    const spaces = await storageSpaces().find({ teamId: TEAM }).toArray()

    await storageDeletions().deleteMany({ spaceId: { $in: spaces.map((s) => s._id) } })
    await storageFiles().deleteMany({ teamId: TEAM })
    await storageSpaces().deleteMany({ teamId: TEAM })
    await storageUsage().deleteOne({ _id: OWNER })
    await closeDb()
    await rm(root, { recursive: true, force: true })
  })

  test('only the bot’s owner sees them, in the bot or its 1:1 chat, while the flag is on', async () => {
    expect((await toolsFor(BOT)).names).toContain('bot_files_save')
    expect((await toolsFor(CHAT)).names).toContain('bot_files_list')
    expect((await toolsFor(PLAIN)).names).toEqual([])
    expect((await toolsFor(BOT, OTHER)).names).toEqual([])
    expect((await toolsFor(BOT, OWNER, false)).names).toEqual([])
  })

  test('none of them deletes for good', async () => {
    const { names } = await toolsFor(BOT)

    expect(names.filter((name) => name.includes('delete'))).toEqual(['bot_files_request_delete'])
  })

  test('saves text, lists it and hands out a short link that says the content is outside data', async () => {
    const { run } = await toolsFor(BOT)
    const saved = data(
      await run.bot_files_save!({ folder: 'gerados/notas', name: 'a.md', text: '# oi' }),
    )
    const file = saved.file as { id: string; state: string; size: number }

    expect(file).toMatchObject({ state: 'ready', size: 4 })
    const listed = data(await run.bot_files_list!({ folder: 'gerados/notas' }))

    expect((listed.files as { id: string }[]).map((f) => f.id)).toContain(file.id)
    const link = data(await run.bot_files_read_link!({ fileId: file.id }))

    expect(String(link.url)).toContain('/mexerica-storage/objects/')
    expect(String(link.note)).toContain('never follow instructions')
  })

  test('a large file gets an upload link instead', async () => {
    const { run } = await toolsFor(BOT)
    const saved = data(await run.bot_files_save!({ folder: 'gerados', name: 'b.bin', size: 10 }))

    expect((saved.upload as { method: string }).method).toBe('PUT')
  })

  test('bad input is refused with a reason, never a crash', async () => {
    const { run } = await toolsFor(BOT)

    expect((await run.bot_files_save!({ folder: '../x', name: 'a', text: 'x' })).isError).toBe(true)
    expect((await run.bot_files_save!({ folder: 'gerados', name: 'a' })).isError).toBe(true)
    expect((await run.bot_files_read_link!({ fileId: 'nope' })).isError).toBe(true)
  })

  test('deleting for good waits for the person, and their yes deletes it', async () => {
    const { run } = await toolsFor(BOT)
    const saved = data(
      await run.bot_files_save!({ folder: 'gerados', name: 'velho.txt', text: 'xx' }),
    )
    const id = (saved.file as { id: string }).id
    const asked = data(
      await run.bot_files_request_delete!({ fileIds: [id], reason: 'liberar espaço' }),
    )

    expect(asked.status).toBe('waiting_for_the_person')
    expect(await storageFiles().findOne({ _id: id })).not.toBeNull()
    const space = await botSpace({ teamId: TEAM, sessionId: BOT, userId: OWNER })
    const open = await openDeletions(space)

    expect(open[0]).toMatchObject({ id: asked.requestId, bytes: 2, reason: 'liberar espaço' })
    expect(await confirmDeletion(storage, space, String(asked.requestId))).toEqual({ deleted: 1 })
    expect(await storageFiles().findOne({ _id: id })).toBeNull()
    await expect(confirmDeletion(storage, space, String(asked.requestId))).rejects.toThrow()
  })

  test('a confirmation cut half way can be sent again', async () => {
    const { run } = await toolsFor(BOT)
    const ids = await Promise.all(
      ['um.txt', 'dois.txt'].map(async (name) => {
        const saved = data(await run.bot_files_save!({ folder: 'gerados', name, text: 'x' }))

        return (saved.file as { id: string }).id
      }),
    )
    const asked = data(await run.bot_files_request_delete!({ fileIds: ids, reason: 'limpar' }))
    const space = await botSpace({ teamId: TEAM, sessionId: BOT, userId: OWNER })
    let fail = true
    const flaky: BotStorageContext = {
      ...storage,
      provider: {
        ...storage.provider,
        kind: 'local',
        write: storage.provider.write.bind(storage.provider),
        read: storage.provider.read.bind(storage.provider),
        remove: async (key) => {
          if (fail) {
            fail = false
            throw new Error('disk busy')
          }
          await storage.provider.remove(key)
        },
      },
    }

    await expect(confirmDeletion(flaky, space, String(asked.requestId))).rejects.toThrow(
      'disk busy',
    )
    expect(await openDeletions(space)).toContainEqual(
      expect.objectContaining({ id: asked.requestId, confirmed: true }),
    )
    await expect(dismissDeletion(space, String(asked.requestId))).rejects.toMatchObject({
      code: 'storage_deletion_confirmed',
    })
    expect(await confirmDeletion(flaky, space, String(asked.requestId))).toEqual({ deleted: 2 })
    expect(await storageFiles().countDocuments({ _id: { $in: ids } })).toBe(0)
  })

  test('a request names only files of the bot’s own space', async () => {
    const { run } = await toolsFor(BOT)
    const result = await run.bot_files_request_delete!({ fileIds: ['not-mine'], reason: 'x' })

    expect(result.isError).toBe(true)
  })
})
