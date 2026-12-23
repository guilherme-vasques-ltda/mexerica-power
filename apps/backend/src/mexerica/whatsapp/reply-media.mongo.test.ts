// Modified by Guilherme Vasques Ltda for Mexerica. See NOTICE.
import { mkdtemp, rm } from 'node:fs/promises'
import { tmpdir } from 'node:os'
import { join } from 'node:path'

import { afterAll, beforeAll, describe, expect, test } from 'bun:test'

import { closeDb, connectDb } from '@/lib/db'
import { botSpace, createPendingFile, receiveFile } from '@/mexerica/bot-storage/files'
import { LocalDiskProvider } from '@/mexerica/bot-storage/providers/local'
import { storageFiles, storageSpaces, storageUsage } from '@/mexerica/bot-storage/store'
import { verifyStorageTicket } from '@/mexerica/bot-storage/ticket'
import { trashFile } from '@/mexerica/bot-storage/trash'

import { replyMedia, SEND_FILE_FEATURE, stageFile } from './reply-media'

import type { WhatsappNumber } from './numbers'
import type { BotStorageContext } from '@/mexerica/bot-storage/files'

const mongoEnabled = Boolean(process.env.TEST_MONGODB_URI)
const TEAM = `team${crypto.randomUUID().slice(0, 8)}`
const OWNER = `owner-${crypto.randomUUID()}`
const numberOf = (botId: string) =>
  ({ botId, teamId: TEAM, ownerId: OWNER, generation: 1 }) as unknown as WhatsappNumber
const mine = numberOf(`bot-${crypto.randomUUID()}`)
const other = numberOf(`bot-${crypto.randomUUID()}`)
let root = ''
let storage: BotStorageContext

async function saved(number: WhatsappNumber, name: string, contentType: string) {
  const space = await botSpace({
    teamId: number.teamId,
    sessionId: number.botId,
    userId: number.ownerId,
  })
  const file = await createPendingFile(storage, space, {
    folder: 'gerados',
    name,
    size: 3,
    contentType,
    origin: { kind: 'agent' },
    createdBy: { botSessionId: number.botId },
  })

  return receiveFile(storage, file._id, new Blob([new Uint8Array(3)]).stream())
}

const pick = (over: Partial<Parameters<typeof replyMedia>[0]> = {}) =>
  replyMedia({
    context: () => storage,
    bridge: async () => ({ features: new Set([SEND_FILE_FEATURE]) }),
    ...over,
  })

describe.skipIf(!mongoEnabled)('the file a reply sends, with MongoDB', () => {
  beforeAll(async () => {
    await connectDb()
    root = await mkdtemp(join(tmpdir(), 'whatsapp-reply-media-'))
    storage = { provider: new LocalDiskProvider(root), maxFileBytes: 1024, trashDays: 30 }
  })

  afterAll(async () => {
    await storageFiles().deleteMany({ teamId: TEAM })
    await storageSpaces().deleteMany({ teamId: TEAM })
    await storageUsage().deleteOne({ _id: OWNER })
    await closeDb()
    await rm(root, { recursive: true, force: true })
  })

  test('a file of this bot goes by a link that opens only it', async () => {
    const file = await saved(mine, 'foto.png', 'image/png')
    const ready = await pick()(mine, file._id)
    const asked: [string, Record<string, unknown>][] = []
    const staged = await stageFile(
      {
        request: async (method, params) => {
          asked.push([method, params as Record<string, unknown>])

          return { token: 't1' }
        },
      },
      mine,
      ready,
    )

    await staged.drop()
    const at = { account: mine.botId, generation: mine.generation }
    const { url, ...params } = asked[0]![1] as { url: string }

    expect(params).toEqual({
      ...at,
      type: 'image',
      mimetype: 'image/png',
      name: 'foto.png',
      bytes: 3,
    })
    expect(asked.map(([method]) => method)).toEqual(['file.fetch', 'media.drop'])
    expect(asked[1]![1]).toEqual({ ...at, token: staged.token })
    expect(verifyStorageTicket(url.split('/').at(-1)!, 'get')?.f).toBe(file._id)
  })

  test('another bot’s file, one in the trash or too large is refused', async () => {
    const theirs = await saved(other, 'b.pdf', 'application/pdf')
    const trashed = await trashFile(storage, await saved(mine, 'c.pdf', 'application/pdf'))
    const file = await saved(mine, 'd.pdf', 'application/pdf')

    await expect(pick()(mine, theirs._id)).rejects.toThrow('No such file')
    await expect(pick()(mine, trashed._id)).rejects.toThrow('No such file')
    await expect(
      pick({ context: () => ({ ...storage, maxFileBytes: 2 }) })(mine, file._id),
    ).rejects.toThrow('too large')
  })

  test('the storage off, the computer off or an older component says so', async () => {
    const file = await saved(mine, 'e.pdf', 'application/pdf')

    await expect(pick({ context: () => null })(mine, file._id)).rejects.toThrow('no bot files')
    await expect(pick({ bridge: async () => null })(mine, file._id)).rejects.toThrow('is off')
    await expect(
      pick({ bridge: async () => ({ features: new Set<string>() }) })(mine, file._id),
    ).rejects.toThrow('needs an update')
  })
})
