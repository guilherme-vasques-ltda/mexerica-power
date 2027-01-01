import { mkdtemp, rm } from 'node:fs/promises'
import { tmpdir } from 'node:os'
import { join } from 'node:path'

import { afterAll, beforeAll, describe, expect, test } from 'bun:test'
import { ObjectId } from 'mongodb'

import { agentConversations, agentMessages } from '@/lib/agent/db/shared'
import { closeDb, connectDb } from '@/lib/db'
import { useStorage } from '@/lib/test/doubles/storage'
import { botSpace, createPendingFile, receiveFile } from '@/mexerica/bot-storage/files'
import { LocalDiskProvider } from '@/mexerica/bot-storage/providers/local'
import { fileTransferGroups, fileTransferItems } from '@/models'

import { screenPhotos } from './photos'

import type { PreviewToolContext } from '@/lib/claude-code-preview/preview-tool-context'
import type { BotStorageContext } from '@/mexerica/bot-storage/files'

useStorage({
  getStorageProvider: () =>
    ({
      presignDownload: ({ key }: { key: string }) =>
        Promise.resolve({ url: `https://store.invalid/${key}`, expiresAt: new Date() }),
    }) as never,
})

const teamId = new ObjectId().toHexString()
const userId = new ObjectId().toHexString()
const bot = { teamId, userId, sessionId: `bot-${new ObjectId().toHexString()}` }
const chat = `chat-${new ObjectId().toHexString()}`
const other = `other-${new ObjectId().toHexString()}`
const typed = { teamId, userId, sessionId: bot.sessionId, turnOrigin: 'user' } as PreviewToolContext
const woken = { ...typed, turnOrigin: 'trigger' } as PreviewToolContext
let root = ''
let files: BotStorageContext

/** A finished upload of `name`, posted by `poster` in `sessionId`. */
async function attach(sessionId: string, name: string, contentType: string, poster = userId) {
  const groupId = new ObjectId()
  const at = new Date()
  const expiresAt = new Date(at.getTime() + 60_000)

  await fileTransferGroups().insertOne({
    _id: groupId,
    teamId: new ObjectId(teamId),
    userId: poster,
    sessionId,
    direction: 'upload',
    status: 'ready',
    storageProvider: 's3',
    createdAt: at,
    expiresAt,
  } as never)
  await fileTransferItems().insertOne({
    _id: new ObjectId(),
    groupId,
    teamId: new ObjectId(teamId),
    fileName: name,
    declaredSize: 10,
    contentType,
    bucket: 'b',
    region: 'r',
    objectKey: name,
    status: 'ready',
    createdAt: at,
    expiresAt,
  } as never)
  await agentMessages().insertOne({
    sessionId,
    userId: poster,
    index: 0,
    messageId: groupId.toHexString(),
    role: 'user',
    parts: [{ type: 'transfer-upload', groupId: groupId.toHexString() }],
    metadata: {
      version: 1,
      sender: { type: 'user', id: poster, displayName: 'P' },
      source: 'nuphos',
      sentAt: at.toISOString(),
    },
  } as never)
}

async function keep(owner: typeof bot, name: string, contentType: string) {
  const file = await createPendingFile(files, await botSpace(owner), {
    folder: 'artifacts',
    name,
    size: 3,
    contentType,
    origin: { kind: 'agent' },
    createdBy: { botSessionId: owner.sessionId },
  })

  await receiveFile(files, file._id, new Blob(['abc']).stream())
}

const names = async (ctx: PreviewToolContext) =>
  (await screenPhotos(ctx, bot, () => files))
    .map(({ nome }) => nome)
    .sort((a, b) => a.localeCompare(b))

beforeAll(async () => {
  await connectDb()
  root = await mkdtemp(join(tmpdir(), 'screen-photos-'))
  files = {
    provider: new LocalDiskProvider(root),
    limit: () => Promise.resolve(null),
    maxFileBytes: 1024,
    trashDays: 30,
  } as unknown as BotStorageContext
  const conversation = (sessionId: string, changes: Record<string, unknown> = {}) =>
    ({
      sessionId,
      teamId,
      userId,
      title: sessionId,
      firstMessage: '',
      messageCount: 0,
      createdAt: new Date(),
      lastActiveAt: new Date(),
      ...changes,
    }) as never

  await agentConversations().insertMany([
    conversation(bot.sessionId, {
      avatar: '07-ada',
      claudeCodePreviewContext: { notebookSource: { channelId: chat } },
    }),
    conversation(chat, { kind: 'channel', agentSessionIds: [bot.sessionId] }),
    conversation(other),
  ])
  await attach(bot.sessionId, 'typed.png', 'image/png')
  await attach(chat, 'chat.jpg', 'image/jpeg')
  await attach(other, 'elsewhere.png', 'image/png')
  await attach(chat, 'logo.svg', 'image/svg+xml')
  await keep(bot, 'kept.webp', 'image/webp')
  await keep(bot, 'notes.txt', 'text/plain')
  await keep({ ...bot, sessionId: 'another-bot' }, 'not-mine.png', 'image/png')
})

afterAll(async () => {
  await rm(root, { recursive: true, force: true })
  await closeDb()
})

describe('the photos a screen may show', () => {
  test('are this conversation’s images and this Agent’s own', async () => {
    expect(await names(typed)).toEqual(['kept.webp', 'typed.png'])
    expect(await names(woken)).toEqual(['chat.jpg', 'kept.webp'])
  })

  test('nothing of another person’s conversation', async () => {
    const someone = { ...typed, userId: new ObjectId().toHexString() }

    expect(await screenPhotos(someone, bot, () => null)).toHaveLength(0)
  })

  test('reads the bytes of a kept file', async () => {
    const [kept] = (await screenPhotos(typed, bot, () => files)).filter(
      ({ origem }) => origem === 'arquivos',
    )

    expect((await kept!.read())?.toString()).toBe('abc')
  })

  test('with the files off, only the conversation', async () => {
    expect((await screenPhotos(typed, bot, () => null)).map(({ nome }) => nome)).toEqual([
      'typed.png',
    ])
  })
})
