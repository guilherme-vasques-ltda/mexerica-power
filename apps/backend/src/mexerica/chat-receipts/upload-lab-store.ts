import { createHash, randomBytes } from 'node:crypto'

import { MongoServerError, ObjectId } from 'mongodb'

import { db, withTransaction } from '@/lib/db'
import { AppError } from '@/lib/errors'
import { objectKey } from '@/lib/file-transfer/service-shared'
import { fileTransferGroups, fileTransferItems } from '@/models'

import { fingerprintUploadIntent } from './upload-contract'

import type { UploadPart, UploadScope } from './upload-contract'
import type { Filter, UpdateFilter } from 'mongodb'

type LabReceipt = UploadPart & { _id: string; fingerprint: string }
type Selection = { uploadId: string; length: number; sha256: string; fileName: string }
type AdapterStorage = { id: 'simulated'; bucket: string; region: string }

export const labReceipts = () => db().collection<LabReceipt>('mexerica_upload_lab_receipts')

function keyFor(scope: UploadScope, uploadId: string) {
  return createHash('sha256')
    .update(JSON.stringify([scope.account, scope.owner, scope.team, scope.conversation, uploadId]))
    .digest('hex')
}

export const scopedUpload = (scope: UploadScope, uploadId: string) => ({
  _id: keyFor(scope, uploadId),
  'scope.account': scope.account,
  'scope.owner': scope.owner,
  'scope.team': scope.team,
  'scope.conversation': scope.conversation,
  key: uploadId,
})

export async function createLabUpload(
  scope: UploadScope,
  input: Selection,
  key: Buffer,
  now: number,
  storage: AdapterStorage,
) {
  const group = new ObjectId(randomBytes(12))
  const item = new ObjectId(randomBytes(12))
  const team = new ObjectId(scope.team)
  const createdAt = new Date(now)
  const expiresAt = new Date(now + 30 * 60_000)
  const selection = scopedUpload(scope, input.uploadId)
  const fingerprint = fingerprintUploadIntent(
    scope,
    input.uploadId,
    input,
    createHash('sha256').update(key).update(input.fileName).digest(),
    1,
  )
  const row: LabReceipt = {
    _id: selection._id,
    scope,
    key: input.uploadId,
    group: group.toHexString(),
    part: item.toHexString(),
    phase: 'pending',
    attempts: 0,
    intent: { length: input.length, sha256: input.sha256 },
    expiresAt: +expiresAt,
    fingerprint,
  }

  try {
    await withTransaction(async (session) => {
      await labReceipts().insertOne(row, { session })
      await fileTransferGroups().insertOne(
        {
          _id: group,
          teamId: team,
          userId: scope.account,
          sessionId: scope.conversation,
          direction: 'upload',
          status: 'pending',
          storageProvider: storage.id,
          createdAt,
          expiresAt,
        },
        { session },
      )
      await fileTransferItems().insertOne(
        {
          _id: item,
          groupId: group,
          teamId: team,
          fileName: input.fileName,
          contentType: null,
          declaredSize: input.length,
          storageProvider: storage.id,
          bucket: storage.bucket,
          region: storage.region,
          objectKey: objectKey(team, group, item),
          status: 'pending',
          createdAt,
          expiresAt,
        },
        { session },
      )
    })

    return row
  } catch (error) {
    if (!(error instanceof MongoServerError) || error.code !== 11000) throw error
  }
  const existing = await labReceipts().findOne(selection)

  if (!existing) throw new AppError(404, 'not_found', 'Upload not found.')
  if (existing.fingerprint !== row.fingerprint)
    throw new AppError(409, 'upload_intent_conflict', 'This file does not match the saved upload.')

  return existing
}

export async function labTarget(row: LabReceipt) {
  const team = new ObjectId(row.scope.team)
  const groupId = new ObjectId(row.group)
  const group = await fileTransferGroups().findOne({
    _id: groupId,
    teamId: team,
    userId: row.scope.account,
    sessionId: row.scope.conversation,
    direction: 'upload',
    storageProvider: 'simulated',
  })

  if (!group) return null
  const item = await fileTransferItems().findOne({
    _id: new ObjectId(row.part),
    groupId,
    teamId: team,
    storageProvider: 'simulated',
  })

  return (
    item && {
      key: item.objectKey,
      length: row.intent.length,
      sha256: row.intent.sha256,
      bucket: item.bucket,
      region: item.region,
    }
  )
}

export async function persistLabObservation(row: LabReceipt, next: UploadPart, now: number) {
  const filter: Filter<LabReceipt> = {
    ...scopedUpload(row.scope, row.key),
    group: row.group,
    part: row.part,
    phase: row.phase,
    attempts: row.attempts,
    ticketUntil: row.ticketUntil,
    expiresAt: { $gt: now },
    messageAccepted: row.messageAccepted ?? { $ne: true },
  }
  let saved = false

  await withTransaction(async (session) => {
    saved = false
    const update: UpdateFilter<LabReceipt> =
      next.ticketUntil === undefined
        ? { $unset: { ticketUntil: '' }, $set: { phase: next.phase } }
        : { $set: { phase: next.phase } }
    const changed = await labReceipts().updateOne(filter, update, { session })

    if (!changed.matchedCount) return
    if (next.phase === 'confirmed') {
      const team = new ObjectId(row.scope.team)
      const groupId = new ObjectId(row.group)
      const group = await fileTransferGroups().updateOne(
        {
          _id: groupId,
          teamId: team,
          userId: row.scope.account,
          sessionId: row.scope.conversation,
          storageProvider: 'simulated',
          status: 'pending',
        },
        { $set: { status: 'ready' } },
        { session },
      )
      const file = await fileTransferItems().updateOne(
        {
          _id: new ObjectId(row.part),
          groupId,
          teamId: team,
          storageProvider: 'simulated',
          status: 'pending',
        },
        { $set: { status: 'ready', actualSize: row.intent.length, finalizedAt: new Date(now) } },
        { session },
      )

      if (!group.matchedCount || !file.matchedCount)
        throw new AppError(404, 'not_found', 'Upload not found.')
    }
    saved = true
  })

  return saved
}

export async function eraseLabUploads(query: Filter<LabReceipt>) {
  for await (const row of labReceipts().find(query)) {
    const teamId = new ObjectId(row.scope.team)
    const groupId = new ObjectId(row.group)

    await withTransaction(async (session) => {
      const removed = await labReceipts().deleteOne(
        {
          ...scopedUpload(row.scope, row.key),
          group: row.group,
          part: row.part,
        },
        { session },
      )

      if (!removed.deletedCount) return
      await fileTransferItems().deleteOne(
        {
          _id: new ObjectId(row.part),
          groupId,
          teamId,
          storageProvider: 'simulated',
        },
        { session },
      )
      await fileTransferGroups().deleteOne(
        {
          _id: groupId,
          teamId,
          userId: row.scope.account,
          sessionId: row.scope.conversation,
          storageProvider: 'simulated',
        },
        { session },
      )
    })
  }
}
