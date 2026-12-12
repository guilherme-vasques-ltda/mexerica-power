// Moving a document to its payer's place now (MEP-427): every file of it (revisions, publication
// and comment texts) that is elsewhere is copied there and checked, then the document points at
// the copies in one transaction. The old copies stay until the payer confirms their removal.
import { randomUUID } from 'node:crypto'
import { extname } from 'node:path'

import { withTransaction } from '@/lib/db'
import { AppError } from '@/lib/errors'

import { createPendingFile, ensureSpace, receiveFile } from '../bot-storage/files'
import { parsed } from '../bot-storage/http'
import { atPlace } from '../bot-storage/move-items'
import { storageFiles, storageSpaces } from '../bot-storage/store'

import { actorFor, denied, missing, permissions } from './access'
import { moveSchema } from './schema'
import { conflict, discardStaged, documents, purgeRetired, readBytes } from './storage'

import type { Actor } from './access'
import type { DocumentRow } from './storage'
import type { BotStorageContext } from '../bot-storage/files'
import type { StorageFile, StorageSpace } from '../bot-storage/types'

/** Every file the document names now: revisions, the publication and comment texts. */
function fileIds(row: DocumentRow) {
  return [
    ...new Set(
      [
        row.head.fileId,
        ...row.history.map((rev) => rev.fileId),
        row.published?.fileId,
        ...row.comments.map((comment) => comment.fileId),
      ].filter((id): id is string => Boolean(id)),
    ),
  ]
}

function remap(row: DocumentRow, copies: Map<string, string>) {
  const to = (id: string) => copies.get(id) ?? id

  row.head.fileId = to(row.head.fileId)
  for (const rev of row.history) rev.fileId = to(rev.fileId)
  if (row.published) row.published.fileId = to(row.published.fileId)
  for (const comment of row.comments) if (comment.fileId) comment.fileId = to(comment.fileId)
}

/** The document, if the actor pays for it: only its payer moves it or drops its old copies. */
async function payerRow(actor: Actor, id: string, expectedSequence: number) {
  const row = await documents().findOne({ _id: id, teamId: actor.teamId })

  if (!row) return missing()
  const rights = await permissions(actor)(row)

  if (!rights) return missing()
  if (!rights.canMove) return denied()
  if (row.sequence !== expectedSequence) return conflict()

  return { row, payer: rights.payer }
}

async function copy(
  ctx: BotStorageContext,
  actor: Actor,
  space: StorageSpace,
  file: StorageFile,
  place: NonNullable<BotStorageContext['place']>,
) {
  const { bytes } = await readBytes(ctx, actor.teamId, file._id)
  const pending = await createPendingFile({ ...ctx, place }, space, {
    folder: file.folder,
    name: `${randomUUID()}${extname(file.name)}`,
    size: bytes.length,
    contentType: file.contentType,
    origin: {
      kind: 'document',
      staged: true,
      ...(file.origin.kind === 'document' && file.origin.comment ? { comment: true } : {}),
    },
    createdBy: { userId: actor.userId },
  })
  const copied = await receiveFile(ctx, pending._id, new Blob([bytes]).stream())

  if (copied.size !== file.size || copied.sha256 !== file.sha256) {
    await discardStaged(ctx, copied._id).catch(() => {})
    throw new AppError(503, 'drive_move_mismatch', 'A copy did not match its original')
  }

  return copied
}

/** Copies what is not at the payer's place yet and points the document at the copies. */
export async function moveFor(ctx: BotStorageContext, actor: Actor, id: string, body: unknown) {
  const { expectedSequence } = parsed(moveSchema, body)
  const { row, payer } = await payerRow(actor, id, expectedSequence)
  const ids = fileIds(row)
  const files = await storageFiles()
    .find({ _id: { $in: ids }, teamId: actor.teamId, 'origin.kind': 'document' })
    .toArray()

  if (files.length !== ids.length || !ctx.documentPlace)
    throw new AppError(503, 'drive_missing_revision', 'This version is unavailable')
  // A source that is off fails here, before anything changes.
  const probed = new Set<string>()

  for (const file of files) {
    const key = JSON.stringify(file.location)

    if (probed.has(key)) continue
    probed.add(key)
    await readBytes(ctx, actor.teamId, file._id)
  }
  const before = await storageSpaces().findOne({ _id: files[0]!.spaceId })

  if (before && before.payerUserId !== payer)
    await storageSpaces().updateOne(
      { _id: before._id, payerUserId: before.payerUserId },
      { $addToSet: { formerPayers: before.payerUserId } },
    )
  const space = await ensureSpace({
    teamId: actor.teamId,
    kind: 'document',
    ref: row._id,
    payerUserId: payer,
  })
  const hint = row.scope === 'bot' && row.ref ? { bot: row.ref } : {}
  const to = await ctx.documentPlace(hint)(space)
  const away = new Set(
    (
      await storageFiles()
        .find({ _id: { $in: ids }, $nor: [atPlace(to)] }, { projection: { _id: 1 } })
        .toArray()
    ).map((file) => file._id),
  )
  const copies = new Map<string, string>()

  try {
    for (const file of files.filter((found) => away.has(found._id)))
      copies.set(file._id, (await copy(ctx, actor, space, file, () => Promise.resolve(to)))._id)
    const live = await actorFor(actor.teamId, actor.userId)

    if (!(await permissions(live)(row))?.canMove) denied()
    remap(row, copies)
    row.leftovers = [...(row.leftovers ?? []), ...copies.keys()]
    row.sequence++
    await withTransaction(async (session) => {
      const attached = await storageFiles().updateMany(
        { _id: { $in: [...copies.values()] }, state: 'ready', 'origin.staged': true },
        { $unset: { 'origin.staged': '' } },
        { session },
      )

      if (attached.matchedCount !== copies.size) conflict()
      const updated = await documents().replaceOne(
        { _id: row._id, teamId: actor.teamId, sequence: expectedSequence },
        row,
        { session },
      )

      if (!updated.matchedCount) conflict()
    })
  } catch (error) {
    for (const copied of copies.values()) await discardStaged(ctx, copied).catch(() => {})
    throw error
  }

  return { sequence: row.sequence, leftovers: row.leftovers.length }
}

/** The payer's yes: the old copies a move left go now; one that fails waits for the trash sweep. */
export async function confirmMoveFor(
  ctx: BotStorageContext,
  actor: Actor,
  id: string,
  body: unknown,
) {
  const { expectedSequence } = parsed(moveSchema, body)
  const { row } = await payerRow(actor, id, expectedSequence)
  const leftovers = row.leftovers ?? []
  const at = new Date()

  await withTransaction(async (session) => {
    await storageFiles().updateMany(
      {
        _id: { $in: leftovers },
        teamId: actor.teamId,
        'origin.kind': 'document',
        state: 'ready',
        trashedAt: { $exists: false },
      },
      { $set: { trashedAt: at, purgeAfter: at, updatedAt: at } },
      { session },
    )
    const updated = await documents().updateOne(
      { _id: row._id, teamId: actor.teamId, sequence: expectedSequence },
      { $inc: { sequence: 1 }, $unset: { leftovers: '' } },
      { session },
    )

    if (!updated.matchedCount) conflict()
  })
  for (const leftover of leftovers) await purgeRetired(ctx, leftover).catch(() => {})

  return { sequence: expectedSequence + 1, leftovers: 0 }
}
