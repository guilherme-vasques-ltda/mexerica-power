// MEP-1285: a photo sent from the phone apps reached the turn as "This transfer belongs to
// another conversation". The apps upload through the team mount, so the group has no
// conversation; the turn reads it with its own conversation and was refused.
import { beforeEach, expect, test } from 'bun:test'
import { ObjectId } from 'mongodb'

import { AppError } from '@/lib/errors'
import { real } from '@/lib/test/doubles/file-transfer-service'
import { useModels } from '@/lib/test/doubles/models'
import { useStorage } from '@/lib/test/doubles/storage'
import { localizedErrorMessage } from '@/mexerica/error-copy'
import { inTurnLanguage, TRANSFER_OTHER_CONVERSATION } from '@/mexerica/transfer-conversation'

type Group = {
  _id: ObjectId
  teamId: ObjectId
  userId: string
  sessionId?: string
  direction: 'upload' | 'download'
  status: string
  createdAt: Date
  expiresAt: Date
}

const teamId = new ObjectId()
let group: Group

useModels({
  fileTransferGroups: () => ({
    findOne: async () => ({ ...group }),
    updateOne: async (
      filter: { sessionId?: { $exists: boolean } },
      update: { $set: { sessionId: string } },
    ) => {
      if (filter.sessionId?.$exists === false && group.sessionId !== undefined)
        return { matchedCount: 0, modifiedCount: 0 }
      group = { ...group, ...update.$set }

      return { matchedCount: 1, modifiedCount: 1 }
    },
  }),
  fileTransferItems: () => ({
    find: () => ({
      toArray: async () => [
        {
          _id: new ObjectId(),
          groupId: group._id,
          teamId,
          fileName: 'Photo.jpg',
          relPath: '1-Photo.jpg',
          declaredSize: 10,
          actualSize: 10,
          contentType: 'image/jpeg',
          status: 'ready',
          bucket: 'test',
          region: 'test',
          objectKey: 'test',
        },
      ],
    }),
  }),
})
useStorage({
  getStorageProvider: () => ({
    id: 'test',
    bucket: 'test',
    region: 'test',
    presignDownload: async () => ({ url: 'https://download.test', expiresAt: new Date() }),
  }),
})

const phoneUpload = (over: Partial<Group> = {}): Group => ({
  _id: new ObjectId(),
  teamId,
  userId: 'sender',
  direction: 'upload',
  status: 'ready',
  createdAt: new Date(),
  expiresAt: new Date(Date.now() + 60_000),
  ...over,
})
const read = (userId: string, sessionId: string) =>
  real.resolveDownloads({ teamId, userId, sessionId }, group._id.toHexString())

beforeEach(() => {
  group = phoneUpload()
})

test("the sender's phone upload reaches the turn of a new or old conversation", async () => {
  const view = await read('sender', 'conversation-a')

  expect(view.files.map((file) => [file.fileName, file.status])).toEqual([['Photo.jpg', 'ready']])
  expect(group.sessionId).toBe('conversation-a')
  // The same conversation reads it again: the bot pulling it, a retry.
  expect((await read('sender', 'conversation-a')).files).toHaveLength(1)
})

test('once claimed, another conversation is still refused, in plain words', async () => {
  await read('sender', 'conversation-a')

  const refusal = await read('sender', 'conversation-b').catch((err: unknown) => err)

  expect(refusal).toMatchObject({ status: 403, code: TRANSFER_OTHER_CONVERSATION })
  expect((refusal as Error).message).not.toContain('belongs to another conversation')
  expect(group.sessionId).toBe('conversation-a')
})

test("someone else's upload or a bot's download is never claimed", async () => {
  group = phoneUpload({ userId: 'teammate' })
  await expect(read('sender', 'conversation-a')).rejects.toMatchObject({
    code: TRANSFER_OTHER_CONVERSATION,
  })
  expect(group.sessionId).toBeUndefined()

  group = phoneUpload({ direction: 'download' })
  await expect(read('sender', 'conversation-a')).rejects.toMatchObject({
    code: TRANSFER_OTHER_CONVERSATION,
  })
  expect(group.sessionId).toBeUndefined()
})

test('a turn refusal reads in the app language, never as the technical English', () => {
  for (const [locale, language] of [
    ['pt-BR', 'pt-BR'],
    ['es-ES', 'es'],
    ['ja-JP', 'ja'],
  ] as const) {
    expect(() =>
      inTurnLanguage(locale)(new AppError(403, TRANSFER_OTHER_CONVERSATION, 'English')),
    ).toThrow(localizedErrorMessage(TRANSFER_OTHER_CONVERSATION, '', language))
  }
  const other = new AppError(409, 'conversation_busy', 'busy')

  expect(() => inTurnLanguage('pt-BR')(other)).toThrow(other)
})
