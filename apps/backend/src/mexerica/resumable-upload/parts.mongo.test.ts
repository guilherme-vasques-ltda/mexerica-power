import { afterAll, beforeAll, beforeEach, expect, test } from 'bun:test'
import { ObjectId } from 'mongodb'

import { closeDb, connectDb } from '@/lib/db'
import { createTransfer, finalizeTransfer } from '@/lib/file-transfer/service'
import { useStorage } from '@/lib/test/doubles/storage'
import { fileTransferAdmissions, fileTransferGroups, fileTransferItems } from '@/models'

import { missingParts, partSizeFor, planParts } from './parts'

import type { StorageProvider } from '@/lib/storage'

const MIB = 1024 * 1024
const teamId = new ObjectId()
const scope = { teamId, userId: 'owner' }
const link = async (url: string) => ({ url, expiresAt: new Date() })

/** A store that keeps only sizes: parts per upload, and whole objects. */
let uploads = new Map<string, Map<number, number>>()
let objects = new Map<string, number>()
let started = 0

const provider: StorageProvider = {
  id: 'test',
  bucket: 'test',
  region: 'test',
  presignUpload: (key) => link(`https://store.test/${key}`),
  presignDownload: (ref) => link(`https://store.test/${ref.key}`),
  headObject: async ({ key }) =>
    objects.has(key) ? { size: objects.get(key)!, contentType: null } : null,
  deleteObject: async ({ key }) => {
    objects.delete(key)
  },
  startParts: async () => {
    uploads.set(`upload-${String(++started)}`, new Map())

    return `upload-${String(started)}`
  },
  presignPart: (_ref, uploadId, number) => link(`${uploadId}#${String(number)}`),
  listParts: async (_ref, uploadId) => {
    const held = uploads.get(uploadId)

    return held
      ? [...held].map(([number, size]) => ({ number, size, etag: `e${String(number)}` }))
      : null
  },
  joinParts: async ({ key }, uploadId, parts) => {
    objects.set(
      key,
      parts.reduce((sum, { size }) => sum + size, 0),
    )
    uploads.delete(uploadId)
  },
  abortParts: async (_ref, uploadId) => {
    uploads.delete(uploadId)
  },
}

useStorage({ getStorageProvider: () => provider })

beforeAll(async () => {
  if (process.env.TEST_MONGODB_URI) await connectDb()
})
beforeEach(() => {
  uploads = new Map()
  objects = new Map()
  started = 0
})
afterAll(async () => {
  if (!process.env.TEST_MONGODB_URI) return
  await fileTransferGroups().deleteMany({ teamId })
  await fileTransferItems().deleteMany({ teamId })
  await fileTransferAdmissions().deleteMany({ _id: { $regex: `^${teamId.toHexString()}` } })
  await closeDb()
})

const open = async (size: number) => {
  const created = await createTransfer(scope, 'upload', [{ fileName: 'video.mp4', size }])

  return [created.groupId, created.files[0]!.id] as const
}
const arrive = (uploadUrl: string, size: number) => {
  const [uploadId, number] = uploadUrl.split('#')

  uploads.get(uploadId!)!.set(Number(number), size)
}

test('parts cover the file exactly, within what the store takes', () => {
  for (const size of [1, 8 * MIB, 20 * MIB + 1, 9000 * MIB]) {
    const parts = planParts(size)

    expect(parts.length).toBeLessThanOrEqual(1000)
    expect(parts.reduce((sum, part) => sum + part.size, 0)).toBe(size)
    expect(parts.at(-1)!.offset + parts.at(-1)!.size).toBe(size)
    expect(partSizeFor(size) % MIB).toBe(0)
  }
})

test.skipIf(!process.env.TEST_MONGODB_URI)(
  'a large file goes on from the parts that arrived',
  async () => {
    const [group, file] = await open(20 * MIB)
    const first = await missingParts(scope, group, file)

    expect(first.parts.map(({ size }) => size / MIB)).toEqual([8, 8, 4])
    arrive(first.parts[0]!.uploadUrl!, 8 * MIB)
    // The connection dropped in the middle: nothing is lost and nothing is ready.
    expect((await finalizeTransfer(scope, group)).status).toBe('failed')
    const next = await missingParts(scope, group, file)

    expect(next.parts.map(({ uploadUrl }) => Boolean(uploadUrl))).toEqual([false, true, true])
    for (const part of next.parts) if (part.uploadUrl) arrive(part.uploadUrl, part.size)
    expect((await finalizeTransfer(scope, group)).status).toBe('ready')
    expect(started).toBe(1)
    const done = await missingParts(scope, group, file)

    expect(done.parts.every(({ uploadUrl }) => !uploadUrl)).toBe(true)
  },
)

test.skipIf(!process.env.TEST_MONGODB_URI)('two callers at once share one upload', async () => {
  const [group, file] = await open(20 * MIB)
  const [a, b] = await Promise.all([
    missingParts(scope, group, file),
    missingParts(scope, group, file),
  ])

  expect(a.parts[0]!.uploadUrl).toBe(b.parts[0]!.uploadUrl)
  expect(uploads.size).toBe(1)
})

test.skipIf(!process.env.TEST_MONGODB_URI)(
  'an upload the store dropped starts over instead of failing',
  async () => {
    const [group, file] = await open(20 * MIB)

    await missingParts(scope, group, file)
    uploads.clear()
    const again = await missingParts(scope, group, file)

    expect(again.parts.every(({ uploadUrl }) => uploadUrl?.startsWith('upload-2'))).toBe(true)
  },
)

test.skipIf(!process.env.TEST_MONGODB_URI)('a small file is one part, sent whole', async () => {
  const [group, file] = await open(1000)
  const { parts } = await missingParts(scope, group, file)

  expect(parts).toHaveLength(1)
  expect(parts[0]!.uploadUrl).toStartWith('https://store.test/')
  expect(started).toBe(0)
})

test.skipIf(!process.env.TEST_MONGODB_URI)(
  'only who opened the transfer sends its bytes, and not after it expired',
  async () => {
    const [group, file] = await open(20 * MIB)

    await expect(missingParts({ teamId, userId: 'mate' }, group, file)).rejects.toMatchObject({
      status: 404,
    })
    await expect(
      missingParts({ teamId: new ObjectId(), userId: 'owner' }, group, file),
    ).rejects.toMatchObject({ status: 404 })
    await fileTransferGroups().updateOne(
      { _id: new ObjectId(group) },
      { $set: { expiresAt: new Date(0) } },
    )
    await expect(missingParts(scope, group, file)).rejects.toMatchObject({ status: 410 })
  },
)
