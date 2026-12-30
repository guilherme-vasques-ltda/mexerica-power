import { createHash, randomUUID } from 'node:crypto'

import { db, withTransaction } from '@/lib/db'
import { AppError } from '@/lib/errors'

import { BotStorageError } from '../bot-storage/errors'
import { createPendingFile, ensureSpace, providerFor, receiveFile } from '../bot-storage/files'
import { storageFiles } from '../bot-storage/store'
import { deleteForever } from '../bot-storage/trash'

import { actorFor, denied, permissions } from './access'

import { checkCreatedSource } from './approved-source'
import type { ApprovedSource } from './approved-source'
import type { StoredComment } from './comments'
import type { Invitation } from './reviews'
import type { Actor } from './access'
import type { DriveGrant, DriveTarget, DriveVersion, WikiLink } from './contract'
import type { BotStorageContext } from '../bot-storage/files'
import type { StorageFile } from '../bot-storage/types'
import type { ClientSession, Filter, UpdateFilter } from 'mongodb'

export type Revision = DriveVersion & {
  fileId: string
  folder: string
  template: boolean
  automaticSince?: number
  references?: WikiLink[]
  /** What its folder was called before a rename, for an editor opened before it (MEP-1825). */
  formerFolders?: string[]
}
export type DocumentRow = DriveTarget & {
  _id: string
  teamId: string
  ownerId: string
  wikiOrigin?: import('../wiki-source').Origin
  head: Revision
  history: Revision[]
  published?: Revision
  approvedSource?: ApprovedSource
  review?: Invitation
  publicationId?: string
  comments: StoredComment[]
  grants: DriveGrant[]
  archived: boolean
  /** Old copies of files a move replaced, kept until the payer confirms (MEP-427). */
  leftovers?: string[]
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
    documents().createIndex({ 'review.token': 1 }, { unique: true, sparse: true }),
    documents().createIndex(
      { teamId: 1, 'comments.external': 1 },
      { partialFilterExpression: { 'comments.external': 'pending' } },
    ),
    dropWordIndex(),
  ]).catch((error: unknown) => {
    indexes = undefined
    throw error
  })
  await indexes
}

// The Wiki no longer keeps hashed words of published pages in the database (MEP-427).
async function dropWordIndex() {
  await documents().updateMany(
    { publishedTerms: { $exists: true } } as Filter<DocumentRow>,
    { $unset: { publishedTerms: '' } } as UpdateFilter<DocumentRow>,
  )
  await documents()
    .dropIndex('teamId_1_publishedTerms_1')
    .catch(() => undefined)
}

export function conflict(): never {
  throw new AppError(
    409,
    'drive_version_conflict',
    'The document changed. Review the current version before saving.',
  )
}

export function readContent(ctx: BotStorageContext, teamId: string, rev: Revision) {
  return readText(ctx, teamId, rev.fileId)
}

/** A document file's text, checked for size and hash; never a substitute for a missing one. */
export async function readText(ctx: BotStorageContext, teamId: string, fileId: string) {
  return new TextDecoder('utf-8', { ignoreBOM: true }).decode(
    (await readBytes(ctx, teamId, fileId)).bytes,
  )
}

/** A document file's bytes and record, checked for size and hash. */
export async function readBytes(ctx: BotStorageContext, teamId: string, fileId: string) {
  const file = await storageFiles().findOne({
    _id: fileId,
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
        return { file, bytes }
    }
  }
  throw new AppError(503, 'drive_missing_revision', 'This version is unavailable')
}

// Document files have no raw listing or ticket endpoint. Only the document ACL grants access.
// Finish the immutable upload, check the writer again and link it in one transaction through
// `commit`. A crash or losing writer leaves only a staged file, recovered by the storage sweep.
export async function saveObject(
  ctx: BotStorageContext,
  actor: Actor,
  payerUserId: string,
  row: DocumentRow,
  object: { bytes: Uint8Array; contentType: string; comment?: true; host?: string },
  commit: (file: StorageFile, session: ClientSession) => Promise<void>,
) {
  const space = await ensureSpace({
    teamId: actor.teamId,
    kind: 'document',
    ref: row._id,
    payerUserId,
  })
  // A document's files go only where documents may live (MEP-427), never to generic fallbacks.
  const hint =
    row.scope === 'bot' && row.ref ? { bot: row.ref } : object.host ? { host: object.host } : {}
  const placing: BotStorageContext = {
    ...ctx,
    place:
      ctx.documentPlace?.(hint) ??
      (() => {
        throw new BotStorageError(409, 'drive_no_place', 'Documents have no place on this server')
      }),
  }
  const pending = await createPendingFile(placing, space, {
    folder: row._id,
    name: `${randomUUID()}.${object.comment ? 'json' : 'md'}`,
    size: object.bytes.length,
    contentType: object.contentType,
    origin: { kind: 'document', staged: true, ...(object.comment ? { comment: true } : {}) },
    createdBy: actor.botId ? { botSessionId: actor.botId } : { userId: actor.userId },
  })
  const file = await receiveFile(ctx, pending._id, new Blob([object.bytes]).stream())

  try {
    // A group member may have lost write access during a slow upload. Changes
    // to the document itself (including revoked grants) are fenced by sequence in `commit`.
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
      await commit(file, session)
    })
  } catch (error) {
    // Never delete bytes on an uncertain commit unless they are still staged.
    await discardStaged(ctx, file._id).catch(() => {})
    throw error
  }
}

export async function writeContent(
  ctx: BotStorageContext,
  actor: Actor,
  payerUserId: string,
  row: DocumentRow,
  content: string,
  retired: string[] = [],
  host?: string,
  validate?: (session: ClientSession) => Promise<void>,
) {
  const bytes = new TextEncoder().encode(content)

  await saveObject(
    ctx,
    actor,
    payerUserId,
    row,
    { bytes, contentType: 'text/markdown', ...(host ? { host } : {}) },
    async (file, session) => {
      row.head.fileId = file._id
      if (row.sequence === 1) {
        if (row.approvedSource) await checkCreatedSource(actor, row, content)
        await validate?.(session)
        await documents().insertOne(row, { session })

        return
      }
      await validate?.(session)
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
            spaceId: file.spaceId,
            folder: row._id,
            'origin.kind': 'document',
            state: 'ready',
          },
          { $set: { trashedAt: at, purgeAfter: at, updatedAt: at } },
          { session },
        )
      }
    },
  )
  for (const id of retired) {
    await purgeRetired(ctx, id).catch(() => {})
  }
}

export async function purgeRetired(ctx: BotStorageContext, id: string) {
  const file = await storageFiles().findOne({
    _id: id,
    trashedAt: { $exists: true },
    'origin.kind': 'document',
  })

  if (file) await deleteForever(ctx, file)
}

export async function discardStaged(ctx: BotStorageContext, id: string) {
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
