// A move of a person's files (MEP-180) never takes Drive documents where documents may not go
// (MEP-427): the operator's bucket and this server's disk only when the operator says so.
import { afterAll, beforeAll, describe, expect, test } from 'bun:test'

import { closeDb, connectDb } from '@/lib/db'

import { ensureSpace } from './files'
import { startMove } from './moves'
import { storageFiles, storageMoveItems, storageMoves, storageSpaces } from './store'

import type { StorageFile, StorageSpace } from './types'
import type { MexericaBotStorageSettings } from '@/config/mexerica-bot-storage'

const TEAM = `team${crypto.randomUUID().slice(0, 8)}`
const managed = {
  endpoint: 'https://bucket.example',
  bucket: 'ours',
  region: 'auto',
  accessKeyId: 'a',
  secretAccessKey: 'b',
}
const settings = (more: Partial<MexericaBotStorageSettings>): MexericaBotStorageSettings => ({
  enabled: true,
  shared: true,
  dir: '/nonexistent-mexerica-test',
  maxFileBytes: 1024,
  trashDays: 1,
  concurrentUploads: 2,
  s3: false,
  s3Endpoints: [],
  encryptionKeyId: 'v1',
  managed: null,
  freeBytes: null,
  alertBytes: null,
  ...more,
})

/** A ready file of the space kept on the payer's computer, so any move would take it. */
async function fileIn(space: StorageSpace) {
  const at = new Date()
  const file: StorageFile = {
    _id: crypto.randomUUID(),
    spaceId: space._id,
    teamId: TEAM,
    folder: space.kind === 'document' ? space.ref : 'gerados',
    name: 'a.md',
    size: 1,
    contentType: 'text/markdown',
    origin: space.kind === 'document' ? { kind: 'document' } : { kind: 'agent' },
    createdBy: { userId: space.payerUserId },
    location: {
      provider: 'device',
      teamId: TEAM,
      spaceId: space._id,
      userId: space.payerUserId,
      deviceId: 'mac',
    },
    objectKey: crypto.randomUUID(),
    state: 'ready',
    createdAt: at,
    updatedAt: at,
  }

  await storageFiles().insertOne(file)

  return file
}

/** Starts a move for a new payer with a bot file and a document; returns what it took. */
async function moved(more: Partial<MexericaBotStorageSettings>) {
  const payer = crypto.randomUUID()
  const bot = await fileIn(
    await ensureSpace({ teamId: TEAM, kind: 'bot', ref: crypto.randomUUID(), payerUserId: payer }),
  )
  const doc = await fileIn(
    await ensureSpace({
      teamId: TEAM,
      kind: 'document',
      ref: crypto.randomUUID(),
      payerUserId: payer,
    }),
  )
  const move = await startMove(settings(more), { teamId: TEAM, userId: payer })
  const items = await storageMoveItems().find({ moveId: move._id }).toArray()
  const taken = new Set(items.map((item) => item.fileId))

  expect(taken.has(bot._id)).toBe(true)

  return { documents: move.documents, document: taken.has(doc._id) }
}

describe.skipIf(!process.env.TEST_MONGODB_URI)('documents in a move (MEP-427)', () => {
  beforeAll(connectDb)

  afterAll(async () => {
    for (const collection of [storageMoveItems(), storageMoves(), storageFiles(), storageSpaces()])
      await collection.deleteMany({ teamId: TEAM } as never)
    await closeDb()
  })

  test("this server's disk takes documents only with driveServerDisk", async () => {
    expect(await moved({})).toEqual({ documents: false, document: false })
    expect(await moved({ driveServerDisk: true })).toEqual({ documents: true, document: true })
  })

  test("the operator's bucket takes documents only with driveManaged", async () => {
    expect(await moved({ managed })).toEqual({ documents: false, document: false })
    expect(await moved({ managed, driveManaged: true })).toEqual({
      documents: true,
      document: true,
    })
  })
})
