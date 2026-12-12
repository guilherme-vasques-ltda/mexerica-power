import { createHash, randomUUID } from 'node:crypto'

import { db, withTransaction } from '@/lib/db'
import { AppError } from '@/lib/errors'

import { BotStorageError } from '../bot-storage/errors'
import { createPendingFile, ensureSpace, providerFor, receiveFile } from '../bot-storage/files'
import { storageFiles } from '../bot-storage/store'
import { deleteForever } from '../bot-storage/trash'

import { actorFor, denied, permissions } from './access'

import type { Actor } from './access'
import type { DriveComment, DriveGrant, DriveTarget, DriveVersion } from './contract'
import type { BotStorageContext } from '../bot-storage/files'

export type Revision = DriveVersion & {
  fileId: string
  folder: string
  template: boolean
  automaticSince?: number
}
export type DocumentRow = DriveTarget & {
  _id: string
  teamId: string
  ownerId: string
  head: Revision
  history: Revision[]
  published?: Revision
  publicationId?: string
  publishedTerms?: string[]
  comments: DriveComment[]
  grants: DriveGrant[]
  archived: boolean
  // Also fence metadata changes (including grant revocation) during a file upload.
  sequence: number
}
export const documents = () => db().collection<DocumentRow>('mexerica_drive_documents')
let indexes: Promise<unknown> | undefined

export async function ensureIndexes() {
  indexes ??= Promise.all([
    documents().createIndex({ teamId: 1, scope: 1, ref: 1 }),
    documents().createIndex({ teamId: 1, ownerId: 1 }),
    documents().createIndex({ teamId: 1, 'grants.id': 1 }),
    documents().createIndex({ teamId: 1, 'published.version': 1 }),
    documents().createIndex(
      { teamId: 1, publishedTerms: 1 },
      { partialFilterExpression: { publishedTerms: { $exists: true } } },
    ),
  ]).catch((error: unknown) => {
    indexes = undefined
    throw error
  })
  await indexes
}

export function conflict(): never {
  throw new AppError(
    409,
    'drive_version_conflict',
    'The document changed. Review the current version before saving.',
  )
}

export async function readContent(ctx: BotStorageContext, teamId: string, rev: Revision) {
  const file = await storageFiles().findOne({
    _id: rev.fileId,
    teamId,
    state: 'ready',
    'origin.kind': 'document',
    trashedAt: { $exists: false },
  })

  if (file) {
    const read = await (
      await providerFor(ctx, file.location)
    )
      .read(file.objectKey)
      .catch((error: unknown) => {
        // Kept on a computer that is off: out of reach for now, not lost.
        if (file.location.provider === 'device' && error instanceof BotStorageError)
          throw new AppError(
            503,
            'drive_host_offline',
            'The computer that keeps this document is off',
          )
        throw error
      })

    if (read && read.size === file.size) {
      const bytes = await new Response(read.body).bytes()

      if (
        bytes.length === file.size &&
        createHash('sha256').update(bytes).digest('hex') === file.sha256
      )
        return new TextDecoder('utf-8', { ignoreBOM: true }).decode(bytes)
    }
  }
  throw new AppError(503, 'drive_missing_revision', 'This version is unavailable')
}

// Revision files have no raw listing or ticket endpoint. Only the document ACL grants access.
// Finish the immutable upload before atomically linking it to the expected head. A crash or
// losing writer leaves only a staged file, recoverable by the regular storage sweep.
export async function writeContent(
  ctx: BotStorageContext,
  actor: Actor,
  payerUserId: string,
  row: DocumentRow,
  content: string,
  retired: string[] = [],
) {
  const space = await ensureSpace({
    teamId: actor.teamId,
    kind: 'document',
    ref: row._id,
    payerUserId,
  })
  const bytes = new TextEncoder().encode(content)
  // A revision goes only where documents may live (MEP-427), never to the generic fallbacks.
  const hint = row.scope === 'bot' && row.ref ? { bot: row.ref } : {}
  const placing: BotStorageContext = {
    ...ctx,
    place: (target, session) => {
      if (!ctx.documentPlace)
        throw new BotStorageError(409, 'drive_no_place', 'Documents have no place on this server')

      return ctx.documentPlace(target, hint, session)
    },
  }
  const pending = await createPendingFile(placing, space, {
    folder: row._id,
    name: `${randomUUID()}.md`,
    size: bytes.length,
    contentType: 'text/markdown',
    origin: { kind: 'document', staged: true },
    createdBy: actor.botId ? { botSessionId: actor.botId } : { userId: actor.userId },
  })
  const file = await receiveFile(ctx, pending._id, new Blob([bytes]).stream())

  row.head.fileId = file._id
  try {
    // A group member may have lost write access during a slow upload. Changes
    // to the document itself (including revoked grants) are fenced by sequence below.
    const live = await actorFor(actor.teamId, actor.userId, actor.botId)
    const rights = await permissions(live)(row)

    if (!rights?.canEdit || rights.payer !== payerUserId) denied()
    await withTransaction(async (session) => {
      const attached = await storageFiles().updateOne(
        { _id: file._id, state: 'ready', 'origin.staged': true, trashedAt: { $exists: false } },
        { $unset: { 'origin.staged': '' } },
        { session },
      )

      if (!attached.matchedCount) conflict()
      if (row.sequence === 1) await documents().insertOne(row, { session })
      else {
        const updated = await documents().replaceOne(
          { _id: row._id, teamId: actor.teamId, sequence: row.sequence - 1 },
          row,
          { session },
        )

        if (!updated.matchedCount) conflict()
        // Detach and enqueue the obsolete bytes in the SAME transaction. A lost
        // CAS never removes a good revision. The normal trash sweep retries failures.
        if (retired.length) {
          const at = new Date()

          await storageFiles().updateMany(
            {
              _id: { $in: retired },
              teamId: row.teamId,
              spaceId: space._id,
              folder: row._id,
              'origin.kind': 'document',
              state: 'ready',
            },
            { $set: { trashedAt: at, purgeAfter: at, updatedAt: at } },
            { session },
          )
        }
      }
    })
  } catch (error) {
    // Never delete bytes on an uncertain commit unless they are still staged.
    await discardStaged(ctx, file._id).catch(() => {})
    throw error
  }
  for (const id of retired) {
    await purgeRetired(ctx, id).catch(() => {})
  }
}

async function purgeRetired(ctx: BotStorageContext, id: string) {
  const file = await storageFiles().findOne({
    _id: id,
    trashedAt: { $exists: true },
    'origin.kind': 'document',
  })

  if (file) await deleteForever(ctx, file)
}

async function discardStaged(ctx: BotStorageContext, id: string) {
  const at = new Date()
  const file = await storageFiles().findOneAndUpdate(
    { _id: id, 'origin.staged': true, state: 'ready', trashedAt: { $exists: false } },
    { $set: { trashedAt: at, purgeAfter: at } },
    { returnDocument: 'after' },
  )

  if (file) await deleteForever(ctx, file)
}

export async function sweepStagedDocuments(ctx: BotStorageContext) {
  const files = await storageFiles()
    .find(
      {
        'origin.staged': true,
        state: 'ready',
        trashedAt: { $exists: false },
        updatedAt: { $lt: new Date(Date.now() - 3600000) },
      },
      { projection: { _id: 1 } },
    )
    .limit(100)
    .toArray()

  for (const file of files) await discardStaged(ctx, file._id)
}
