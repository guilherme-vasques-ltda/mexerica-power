import { randomUUID } from 'node:crypto'
import { extname } from 'node:path'

import { MongoServerError } from 'mongodb'

import { storageObjectKey } from './object-key'
import { StorageSizeError } from './provider'
import { ensureBotStorageIndexes, storageFiles, storageSpaces, storageUsage } from './store'

import type { BotStorageProvider } from './provider'
import type { StorageFile, StorageFileOrigin, StorageSpace } from './types'

export type BotStorageContext = {
  provider: BotStorageProvider
  maxFileBytes: number
  trashDays: number
  now?: () => Date
}

export class BotStorageError extends Error {
  constructor(
    readonly status: 400 | 404 | 409 | 413 | 503,
    readonly code: string,
    message: string,
  ) {
    super(message)
  }
}

const CONTENT_TYPE = /^[\w.+-]{1,127}\/[\w.+-]{1,127}$/u
const LIST_LIMIT = 1000

export const now = (ctx: BotStorageContext) => (ctx.now ?? (() => new Date()))()

/**
 * The owner changed since the space was made (a group or team handed over): the space and the
 * bytes it holds move to the new one, once, by whoever wins the swap.
 */
async function movePayer(space: StorageSpace, payerUserId: string, at: Date) {
  const moved = await storageSpaces().findOneAndUpdate(
    { _id: space._id, payerUserId: space.payerUserId },
    { $set: { payerUserId, updatedAt: at } },
    { returnDocument: 'after' },
  )

  if (!moved) return (await storageSpaces().findOne({ _id: space._id })) ?? space
  const [held] = await storageFiles()
    .aggregate<{ bytes: number }>([
      { $match: { spaceId: space._id, state: 'ready' } },
      { $group: { _id: null, bytes: { $sum: '$size' } } },
    ])
    .toArray()
  const bytes = held?.bytes ?? 0

  if (bytes > 0) {
    await addUsage(space.payerUserId, -bytes, at)
    await addUsage(payerUserId, bytes, at)
  }

  return moved
}

/** A space, made on first use; it is paid for by whoever owns the bot, group or team now. */
export async function ensureSpace(
  key: { teamId: string; kind: StorageSpace['kind']; ref: string; payerUserId: string },
  at = new Date(),
): Promise<StorageSpace> {
  await ensureBotStorageIndexes()
  const filter = { teamId: key.teamId, kind: key.kind, ref: key.ref }
  const upsert = () =>
    storageSpaces().findOneAndUpdate(
      filter,
      {
        $setOnInsert: {
          _id: randomUUID(),
          payerUserId: key.payerUserId,
          location: { provider: 'local' },
          createdAt: at,
          updatedAt: at,
        },
      },
      { upsert: true, returnDocument: 'after' },
    )

  let space: StorageSpace

  try {
    space = (await upsert()) as StorageSpace
  } catch (error) {
    // Two first uses at once: one insert wins the unique index, the other reads it.
    if (!(error instanceof MongoServerError && error.code === 11000)) throw error
    space = (await upsert()) as StorageSpace
  }

  return space.payerUserId === key.payerUserId ? space : movePayer(space, key.payerUserId, at)
}

/** The bot's private space, paid for by the bot's owner. */
export function botSpace(
  bot: { teamId: string; sessionId: string; userId: string },
  at = new Date(),
): Promise<StorageSpace> {
  return ensureSpace(
    { teamId: bot.teamId, kind: 'bot', ref: bot.sessionId, payerUserId: bot.userId },
    at,
  )
}

/** A free name in the folder: the name itself, or "name (2).ext", "name (3).ext"… */
export async function freeName(spaceId: string, folder: string, name: string): Promise<string> {
  const ext = extname(name)
  const stem = ext && ext !== name ? name.slice(0, -ext.length) : name
  const taken = new Set(
    (
      await storageFiles()
        .find(
          { spaceId, folder, trashedAt: { $exists: false }, name: { $regex: `^${escape(stem)}` } },
          { projection: { name: 1 } },
        )
        .limit(LIST_LIMIT)
        .toArray()
    ).map((file) => file.name),
  )

  if (!taken.has(name)) return name
  for (let n = 2; n < LIST_LIMIT + 2; n++) {
    const candidate = `${stem} (${String(n)})${ext && ext !== name ? ext : ''}`

    if (!taken.has(candidate)) return candidate
  }
  throw new BotStorageError(409, 'storage_name_taken', 'A file with this name already exists')
}

function escape(text: string): string {
  return text.replace(/[.*+?^${}()|[\]\\]/gu, '\\$&')
}

export async function listFiles(space: StorageSpace, folder: string, trash: boolean) {
  const files = await storageFiles()
    .find({
      spaceId: space._id,
      state: { $in: ['ready', 'unavailable'] },
      trashedAt: { $exists: trash },
      ...(trash ? {} : { folder }),
    })
    .sort({ name: 1 })
    .limit(LIST_LIMIT)
    .toArray()
  const folders = trash
    ? []
    : (
        await storageFiles().distinct('folder', {
          spaceId: space._id,
          trashedAt: { $exists: false },
          folder: { $regex: `^${escape(folder)}/` },
        })
      )
        .map((path) => path.slice(folder.length + 1).split('/')[0] ?? '')
        .filter((name, index, all) => name && all.indexOf(name) === index)

  return { files: files.map(publicFile), folders }
}

/** What an app sees of a file: never the object key or where the bytes live. */
export function publicFile(file: StorageFile) {
  return {
    id: file._id,
    folder: file.folder,
    name: file.name,
    size: file.size,
    contentType: file.contentType,
    state: file.state === 'uploading' || file.state === 'discarding' ? 'pending' : file.state,
    ...(file.sha256 ? { sha256: file.sha256 } : {}),
    origin: file.origin.kind,
    createdAt: file.createdAt.toISOString(),
    updatedAt: file.updatedAt.toISOString(),
    ...(file.trashedAt ? { trashedAt: file.trashedAt.toISOString() } : {}),
    ...(file.purgeAfter ? { purgeAfter: file.purgeAfter.toISOString() } : {}),
  }
}

export async function createPendingFile(
  ctx: BotStorageContext,
  space: StorageSpace,
  input: {
    folder: string
    name: string
    size: number
    contentType: string
    origin: StorageFileOrigin
    createdBy: StorageFile['createdBy']
  },
): Promise<StorageFile> {
  if (!Number.isSafeInteger(input.size) || input.size < 0)
    throw new BotStorageError(400, 'invalid_request', 'Invalid request')
  if (input.size > ctx.maxFileBytes)
    throw new BotStorageError(413, 'storage_file_too_large', 'This file is too large')
  const at = now(ctx)
  const id = randomUUID()
  const file: StorageFile = {
    _id: id,
    spaceId: space._id,
    teamId: space.teamId,
    folder: input.folder,
    name: await freeName(space._id, input.folder, input.name),
    size: input.size,
    contentType: CONTENT_TYPE.test(input.contentType)
      ? input.contentType
      : 'application/octet-stream',
    origin: input.origin,
    createdBy: input.createdBy,
    location: space.location,
    objectKey: storageObjectKey(space.teamId, space.kind, space._id, id),
    state: 'pending',
    createdAt: at,
    updatedAt: at,
  }

  await storageFiles().insertOne(file)

  return file
}

/** Stores the bytes of a pending file once; a second upload of the same file is refused. */
export async function receiveFile(
  ctx: BotStorageContext,
  fileId: string,
  body: ReadableStream<Uint8Array>,
): Promise<StorageFile> {
  const claimed = await storageFiles().findOneAndUpdate(
    { _id: fileId, state: 'pending' },
    { $set: { state: 'uploading', updatedAt: now(ctx) } },
    { returnDocument: 'after' },
  )

  if (!claimed)
    throw new BotStorageError(409, 'storage_upload_used', 'This upload link was already used')
  const space = await storageSpaces().findOne({ _id: claimed.spaceId })

  try {
    if (!space) throw new BotStorageError(404, 'not_found', 'File not found')
    const { sha256 } = await ctx.provider.write(claimed.objectKey, body, claimed.size)
    const ready = await storageFiles().findOneAndUpdate(
      { _id: fileId, state: 'uploading' },
      { $set: { state: 'ready', sha256, updatedAt: now(ctx) } },
      { returnDocument: 'after' },
    )

    if (!ready) {
      // The record went while the bytes came in: nothing points at them any more.
      await ctx.provider.remove(claimed.objectKey).catch(() => undefined)
      throw new BotStorageError(409, 'storage_upload_used', 'This upload link was already used')
    }
    await addUsage(space.payerUserId, ready.size, now(ctx))

    return ready
  } catch (error) {
    await storageFiles().updateOne(
      { _id: fileId, state: 'uploading' },
      { $set: { state: 'pending', updatedAt: now(ctx) } },
    )
    if (error instanceof StorageSizeError)
      throw new BotStorageError(
        400,
        'storage_size_mismatch',
        'The file does not match its declared size',
      )
    throw error
  }
}

export async function addUsage(userId: string, bytes: number, at: Date) {
  await storageUsage().updateOne(
    { _id: userId },
    { $inc: { bytes }, $set: { updatedAt: at } },
    { upsert: true },
  )
}

export async function fileInSpace(space: StorageSpace, fileId: string): Promise<StorageFile> {
  const file = await storageFiles().findOne({ _id: fileId, spaceId: space._id })

  if (!file || (file.state !== 'ready' && file.state !== 'unavailable'))
    throw new BotStorageError(404, 'not_found', 'File not found')

  return file
}

export async function moveFile(
  ctx: BotStorageContext,
  file: StorageFile,
  to: { folder?: string; name?: string },
) {
  if (file.trashedAt) throw new BotStorageError(409, 'storage_in_trash', 'Restore the file first')
  const folder = to.folder ?? file.folder
  const name = to.name ?? file.name

  if (folder === file.folder && name === file.name) return file
  const free = await freeName(file.spaceId, folder, name)
  const moved = await storageFiles().findOneAndUpdate(
    { _id: file._id, trashedAt: { $exists: false } },
    { $set: { folder, name: free, updatedAt: now(ctx) } },
    { returnDocument: 'after' },
  )

  if (!moved) throw new BotStorageError(404, 'not_found', 'File not found')

  return moved
}
