import { afterAll, beforeAll, describe, expect, test } from 'bun:test'

import { closeDb, connectDb } from '@/lib/db'

import { ensureBotStorageIndexes, storageFiles, storageSpaces } from './store'

const mongoEnabled = Boolean(process.env.TEST_MONGODB_URI)
const team = `bot-storage-test-${crypto.randomUUID()}`

describe.skipIf(!mongoEnabled)('bot storage collections with MongoDB', () => {
  beforeAll(async () => {
    await connectDb()
    await ensureBotStorageIndexes()
  })

  afterAll(async () => {
    await storageSpaces().deleteMany({ teamId: team })
    await storageFiles().deleteMany({ teamId: team })
    await closeDb()
  })

  test('a bot, group or team has one space', async () => {
    const now = new Date()
    const space = {
      teamId: team,
      kind: 'bot' as const,
      ref: 'session-1',
      payerUserId: 'user-1',
      location: { provider: 'local' as const },
      createdAt: now,
      updatedAt: now,
    }

    await storageSpaces().insertOne({ _id: `${team}-a`, ...space })
    await expect(storageSpaces().insertOne({ _id: `${team}-b`, ...space })).rejects.toThrow()
  })

  test('a transfer item is copied into a space once', async () => {
    const now = new Date()
    const file = (id: string) => ({
      _id: id,
      spaceId: `${team}-a`,
      teamId: team,
      folder: 'recebidos',
      name: 'a.txt',
      size: 1,
      contentType: 'text/plain',
      origin: { kind: 'transfer' as const, transferGroupId: 'g', transferItemId: 'i' },
      createdBy: { userId: 'user-1' },
      location: { provider: 'local' as const },
      objectKey: `mexerica/v1/t/bot/s/${id}`,
      state: 'ready' as const,
      createdAt: now,
      updatedAt: now,
    })

    await storageFiles().insertOne(file(`${team}-1`))
    await expect(storageFiles().insertOne(file(`${team}-2`))).rejects.toThrow()
  })
})
