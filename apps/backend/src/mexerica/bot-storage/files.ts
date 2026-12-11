import { randomUUID } from 'node:crypto'
import { extname } from 'node:path'

import { MongoServerError } from 'mongodb'

import { BotStorageError } from './errors'
import { storageObjectKey } from './object-key'
import { StorageSizeError } from './provider'
import {
  discardUpload,
  dropLateBytes,
  failUpload,
  finishUpload,
  insertPending,
  movePayer,
} from './quota'
import { dayFolder, plannedLocation } from './places'
import { ensureBotStorageIndexes, storageFiles, storageSpaces } from './store'
import { whatsappOriginView } from './types'
import { keepAlive } from './upload-beat'

import type { BotStorageProvider } from './provider'
import type { StorageFile, StorageFileOrigin, StorageLocation, StorageSpace } from './types'
import type { ClientSession } from 'mongodb'

export type BotStorageContext = {
  /** The disk, where a space without a bucket of its own keeps its files. */
  provider: BotStorageProvider
  /** A bucket's provider, for files that live in one. */
  providers?: (location: StorageLocation) => Promise<BotStorageProvider>
  /** Where a new file of the space goes: its payer's bucket when they connected one. */
  place?: (space: StorageSpace, session?: ClientSession) => Promise<StorageLocation>
  /** The most a person may keep in the operator's places; none means no limit. */
  limit?: (userId: string) => Promise<number | null>
  maxFileBytes: number
  trashDays: number
  now?: () => Date
  /** How often a running upload refreshes its record; tests shorten it. */
  uploadBeatMs?: number
}

export { BotStorageError } from './errors'
export { dayFolder } from './places'

const CONTENT_TYPE = /^[\w.+-]{1,127}\/[\w.+-]{1,127}$/u
const LIST_LIMIT = 1000

export const now = (ctx: BotStorageContext) => (ctx.now ?? (() => new Date()))()

/** Where a file's bytes are read and written: the disk, or the bucket it was stored in. */
export async function providerFor(
  ctx: BotStorageContext,
  location: StorageLocation,
): Promise<BotStorageProvider> {
  if (location.provider === 'local') return ctx.provider
  if (!ctx.providers)
    throw new BotStorageError(503, 'storage_provider_unavailable', 'This storage is not available')

  return ctx.providers(location)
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

/**
 * Reserves the space's copy of a transfer item before its bytes move (MEP-392): the file record
 * is created in the dated folder (midias/aaaa/mm/dd for what the person sends, artifacts/aaaa/mm/dd
 * for what the bot generates), with the place the context chooses now. When that place is neither
 * the person's own bucket nor the operator's managed one — the server's disk or a computer — the
 * reservation is undone and null comes back, so the temporary transfer store stays the only copy
 * and nothing is held against the person's quota for a copy that must not exist.
 */
export async function createTransferCopy(
  ctx: BotStorageContext,
  space: StorageSpace,
  input: {
    kind: 'midias' | 'artifacts'
    name: string
    size: number
    contentType: string
    origin: StorageFileOrigin
    createdBy: StorageFile['createdBy']
    at?: Date
  },
): Promise<StorageFile | null> {
  if (!plannedLocation(ctx, space)) return null
  const file = await createPendingFile(ctx, space, {
    folder: dayFolder(input.kind, input.at ?? new Date()),
    name: input.name,
    size: input.size,
    contentType: input.contentType,
    origin: input.origin,
    createdBy: input.createdBy,
  })

  if (file.location.provider === 's3' || file.location.provider === 'managed') return file
  await discardUpload(file, { state: 'pending' })

  return null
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
    ...(file.origin.kind === 'whatsapp' ? { whatsapp: whatsappOriginView(file.origin) } : {}),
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
  const name = await freeName(space._id, input.folder, input.name)
  const file: StorageFile = {
    _id: id,
    spaceId: space._id,
    teamId: space.teamId,
    folder: input.folder,
    name,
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

  await insertPending(file, space, ctx)

  return file
}

/** Stores the bytes of a pending file once; a second upload of the same file is refused. */
export async function receiveFile(
  ctx: BotStorageContext,
  fileId: string,
  body: ReadableStream<Uint8Array>,
): Promise<StorageFile> {
  const claimed = await storageFiles().findOneAndUpdate(
    { _id: fileId, state: 'pending', trashedAt: { $exists: false } },
    { $set: { state: 'uploading', updatedAt: now(ctx), guarded: true }, $unset: { sending: '' } },
    { returnDocument: 'after' },
  )

  if (!claimed)
    throw new BotStorageError(409, 'storage_upload_used', 'This upload link was already used')
  const space = await storageSpaces().findOne({ _id: claimed.spaceId })
  const alive = keepAlive(claimed, () => now(ctx), ctx.uploadBeatMs)
  let step: 'before' | 'sent' | 'stored' = 'before'

  try {
    if (!space) throw new BotStorageError(404, 'not_found', 'File not found')
    const provider = await providerFor(ctx, claimed.location)

    step = 'sent'
    const { sha256 } = await provider.write(
      claimed.objectKey,
      alive.guard(body),
      claimed.size,
      alive.signal,
    )

    step = 'stored'
    const ready = await finishUpload(fileId, sha256, now(ctx))

    if (!ready) {
      await dropLateBytes(provider, claimed)
      throw new BotStorageError(409, 'storage_upload_used', 'This upload link was already used')
    }

    return ready
  } catch (error) {
    await failUpload(fileId, now(ctx), error instanceof StorageSizeError ? 'before' : step)
    if (error instanceof StorageSizeError)
      throw new BotStorageError(
        400,
        'storage_size_mismatch',
        'The file does not match its declared size',
      )
    throw error
  } finally {
    alive.stop()
  }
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
