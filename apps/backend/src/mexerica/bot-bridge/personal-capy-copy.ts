// The one copy of a delivered file in a person's Drive: found, waited for, or made.
import { MongoServerError } from 'mongodb'

import { AppError } from '@/lib/errors'

import { createPendingFile, now, providerFor, receiveFile } from '../bot-storage/files'
import { LocalDiskProvider } from '../bot-storage/providers/local'
import { discardUpload } from '../bot-storage/quota'
import { storageFiles } from '../bot-storage/store'

import { fileTooLarge, incompleteDownload, noRoom, placeOffline } from './personal-capy-files'

import type { BotStorageContext } from '../bot-storage/files'
import type { StorageFile, StorageSpace } from '../bot-storage/types'
import type { Download } from './personal-capy-download'

/** A save says it is alive this often; one silent this long has no writer left. */
export const COPY_BEAT_MS = 3000
export const COPY_STALE_MS = 20_000
/** How long a second request waits for the first one's copy. */
const WAIT_MS = 100_000

type Input = Parameters<typeof createPendingFile>[2] & {
  origin: Extract<StorageFile['origin'], { kind: 'capy' }>
}

const byDelivery = (space: StorageSpace, delivery: string) => ({
  spaceId: space._id,
  'origin.kind': 'capy' as const,
  'origin.delivery': delivery,
})

/** Only while still in the trash or on its way out: one just restored keeps its claim. */
const release = (file: StorageFile) =>
  storageFiles().updateOne(
    { _id: file._id, $or: [{ trashedAt: { $exists: true } }, { state: 'discarding' }] },
    { $unset: { 'origin.delivery': '' } },
  )

/** Gives back an upload that will never be ready: its name for this delivery and its room. */
async function dropAttempt(ctx: BotStorageContext, fileId: string) {
  const left = await storageFiles().findOneAndUpdate(
    { _id: fileId, state: { $ne: 'ready' } },
    { $unset: { 'origin.delivery': '' } },
    { returnDocument: 'after' },
  )

  if (left?.state === 'pending') await discardUpload(left, { state: 'pending' })
  // Bytes that may still land stay for the clean-up; what is known to be in goes now.
  if (left?.state !== 'discarding') return
  const provider = await providerFor(ctx, left.location)

  // This writer is done. On the server's disk the fence shuts out anything it had left to land,
  // and works where a clean-up already fenced the file; it stays behind, so only then.
  if (provider instanceof LocalDiskProvider) {
    if (left.sending) await provider.removeFenced(left.objectKey)
    else await provider.remove(left.objectKey).catch(() => provider.removeFenced(left.objectKey))
  } else if (left.sending)
    // Elsewhere, only unsent bytes are known.
    return
  else await provider.remove(left.objectKey)
  await discardUpload(left, { state: 'discarding' })
}

/** A save whose process went away: it can no longer publish, and a new one takes its place. */
async function takeOver(ctx: BotStorageContext, file: StorageFile) {
  const same = { _id: file._id, state: file.state, updatedAt: file.updatedAt }

  if (file.state === 'pending') {
    await discardUpload(file, same)

    return
  }
  await storageFiles().updateOne(same, {
    $set: { state: 'discarding', updatedAt: now(ctx) },
    $unset: { 'origin.delivery': '' },
  })
}

const refused = (error: unknown): AppError | undefined => {
  const code = (error as { code?: unknown }).code

  if (code === 'storage_file_too_large') return fileTooLarge()
  if (code === 'storage_quota_exceeded') return noRoom()
  if (code === 'storage_size_mismatch') return incompleteDownload()
  // Another request took this attempt's place while it was silent.
  if (code === 'storage_upload_used') return incompleteDownload()

  return undefined
}

async function fill(
  ctx: BotStorageContext,
  pending: StorageFile,
  open: () => Promise<Download>,
  confirm: (pendingId: string) => Promise<void>,
) {
  const beat = setInterval(() => {
    void storageFiles()
      .updateOne(
        { _id: pending._id, state: { $in: ['pending', 'uploading'] } },
        { $set: { updatedAt: now(ctx) } },
      )
      .catch(() => undefined)
  }, COPY_BEAT_MS)
  let download: Download | undefined

  try {
    download = await open()

    return await receiveFile(ctx, pending._id, download.body, () => confirm(pending._id))
  } catch (error) {
    // A request that took this one's place also took its claim on the delivery.
    const claim = { _id: pending._id, 'origin.delivery': { $exists: true } }
    // Unread, the claim counts as still held: the attempt is dropped and its error stays.
    const takenOver = await storageFiles()
      .findOne(claim)
      .then(
        (held) => !held,
        () => false,
      )

    await dropAttempt(ctx, pending._id).catch(() => undefined)
    if (download?.failed()) throw incompleteDownload()
    // Our own refusals, the session's and the origin's keep their words.
    if (error instanceof AppError) throw error
    if (takenOver) throw incompleteDownload()
    throw refused(error) ?? (download ? placeOffline() : error)
  } finally {
    clearInterval(beat)
    download?.close()
  }
}

export async function keptCopy(
  ctx: BotStorageContext,
  space: StorageSpace,
  input: Input,
  open: () => Promise<Download>,
  confirm: (pendingId: string) => Promise<void>,
): Promise<{ file: StorageFile; existing: boolean }> {
  const delivery = input.origin.delivery!
  const deadline = Date.now() + WAIT_MS

  while (Date.now() < deadline) {
    const held = await storageFiles().findOne(byDelivery(space, delivery))

    if (held) {
      // In the trash it no longer counts as the copy; one restored later is just a file.
      if (held.trashedAt || held.state === 'discarding') await release(held)
      else if (held.state === 'ready' || held.state === 'unavailable')
        return { file: held, existing: true }
      else if (now(ctx).getTime() - held.updatedAt.getTime() > COPY_STALE_MS)
        await takeOver(ctx, held)
      else await new Promise((done) => setTimeout(done, 200))
      continue
    }
    let pending: StorageFile

    try {
      pending = await createPendingFile(ctx, space, input)
    } catch (error) {
      // Another request got there first, with the delivery or with the last of the room.
      if (error instanceof MongoServerError && error.code === 11000) continue
      if (await storageFiles().findOne(byDelivery(space, delivery))) continue
      throw refused(error) ?? placeOffline()
    }

    return { file: await fill(ctx, pending, open, confirm), existing: false }
  }
  throw incompleteDownload()
}
