// One file of a move (MEP-180 S6): copied to a key of its own, read back and checked, then the
// file record points at the copy in one conditional write, and only then is the old copy noted
// as one to remove. Nothing here removes a key a file record points to.
import { logEvent } from '@/lib/observability'

import { providerFor } from './files'
import { MoveStop, heartbeat, ours, sha256Of } from './move-beat'
import { refusedDestination } from './move-guard'
import { samePlace } from './move-items'
import { swap } from './move-swap'
import { StorageSizeError } from './provider'
import { LocalDiskProvider } from './providers/local'
import { storageFiles, storageMoveItems } from './store'
import { writerDeadline } from './upload-beat'

import type { BotStorageContext } from './files'
import type { BotStorageProvider } from './provider'
import type { StorageMoveItem } from './types'

export const ATTEMPTS = 3
const RETRY_MS = 5 * 60_000

/** Reasons that trying again cannot change. */
const FINAL = new Set([
  'file_gone',
  'file_unavailable',
  'already_there',
  'payer_changed',
  'destination_changed',
])
/** Final reasons that are no failure: the file had nothing to move. */
const SKIPPED = new Set(['file_gone', 'already_there', 'payer_changed', 'destination_changed'])

/** A key of the copy's own, next to the file's first one: ids only, one per move and attempt. */
export function moveKey(
  item: Pick<StorageMoveItem, 'moveId' | 'fileId'>,
  fromKey: string,
  attempt: number,
) {
  return `${fromKey.slice(0, fromKey.lastIndexOf('/'))}/${item.fileId}-${item.moveId.replaceAll('-', '')}-${String(attempt)}`
}

/** Past this, no writer of the attempt can still publish its copy. */
export const leftoverAfter = (startedAt: Date) => new Date(writerDeadline({ createdAt: startedAt }))

/** Takes the row for one more attempt, noting where the file is now; null when it is not to go. */
async function claim(item: StorageMoveItem, at: Date) {
  const file = await storageFiles().findOne({ _id: item.fileId })
  const skip = !file
    ? 'file_gone'
    : file.state !== 'ready'
      ? 'file_unavailable'
      : samePlace(file.location, item.to)
        ? 'already_there'
        : undefined

  if (skip || file?.purgingAt) {
    await storageMoveItems().updateOne(
      { _id: item._id, state: item.state, attempt: item.attempt },
      settled(item, skip ?? 'file_busy', at, item.attempt + 1),
    )

    return null
  }
  const attempt = item.attempt + 1
  const claimed = await storageMoveItems().findOneAndUpdate(
    { _id: item._id, state: item.state, attempt: item.attempt },
    {
      $set: {
        state: 'copying',
        attempt,
        from: file!.location,
        fromKey: file!.objectKey,
        toKey: moveKey(item, file!.objectKey, attempt),
        startedAt: at,
        beatAt: at,
        updatedAt: at,
      },
      $unset: { reason: '', retryAt: '' },
    },
    { returnDocument: 'after' },
  )

  return claimed && { item: claimed, file: file! }
}

/** The row's end for this attempt: tried again later, unless it cannot change or ran out. */
function settled(item: StorageMoveItem, reason: string, at: Date, attempt: number) {
  const again = !FINAL.has(reason) && attempt < ATTEMPTS

  return {
    $set: {
      state: SKIPPED.has(reason) ? ('skipped' as const) : ('failed' as const),
      reason,
      updatedAt: at,
      ...(again ? { retryAt: new Date(at.getTime() + RETRY_MS * attempt) } : {}),
      ...(item.attempt === attempt ? {} : { attempt }),
    },
    ...(again ? {} : { $unset: { retryAt: '' as const } }),
  }
}

/** Reasons that mean the destination is no longer the move's to write. */
const REVOKED = new Set(['payer_changed', 'destination_changed'])
const REVOKED_TRIES = 3

/**
 * A copy written where the move may no longer write goes at once, tried a few times, and the
 * event is logged with ids alone; if it still stands, the leftover sweep takes it later.
 */
async function dropRevoked(target: BotStorageProvider, item: StorageMoveItem, reason: string) {
  let removed = false

  for (let tryNo = 1; tryNo <= REVOKED_TRIES && !removed; tryNo++) {
    removed = await removeUnused(target, item.toKey!).catch(() => false)
    if (!removed && tryNo < REVOKED_TRIES) await Bun.sleep(200 * tryNo)
  }
  logEvent('warn', 'mexerica.bot_storage.move_destination_revoked', {
    moveId: item.moveId,
    fileId: item.fileId,
    reason,
    removed,
  })
}

/** Removes a copy no file points to; a key a file points to is never removed. */
export async function removeUnused(
  provider: BotStorageProvider,
  key: string,
  fenced = false,
): Promise<boolean> {
  if (await storageFiles().countDocuments({ objectKey: key }, { limit: 1 })) return false
  await (fenced && provider instanceof LocalDiskProvider
    ? provider.removeFenced(key)
    : provider.remove(key))

  return true
}

/** Copies one file of a move; returns whether it moved. */
export async function copyItem(
  ctx: BotStorageContext,
  queued: StorageMoveItem,
  clock: () => Date,
): Promise<boolean> {
  const taken = await claim(queued, clock())

  if (!taken) return false
  const { item, file } = taken
  const refused = () => refusedDestination(item, file.spaceId)
  const beat = heartbeat(item, clock, refused)
  let target: BotStorageProvider | undefined
  let wrote = false

  try {
    // Asked again on every attempt, a resumed one included, before the destination is opened.
    const before = await refused()

    if (before) throw new MoveStop(before)
    const source = await providerFor(ctx, item.from!)

    target = await providerFor(ctx, item.to)
    const stored = await source.read(item.fromKey!)

    if (!stored || stored.size !== file.size) throw new MoveStop('source_missing')
    wrote = true
    const { sha256 } = await target
      .write(item.toKey!, beat.guard(stored.body), file.size, beat.signal)
      .catch((error: unknown) => {
        throw error instanceof StorageSizeError ? new MoveStop('source_changed') : error
      })

    // The payer or the bucket may have changed while the last bytes went: a copy that landed
    // where it may no longer be is removed at once below, not left for the leftover sweep.
    const after = await refused()

    if (after) throw new MoveStop(after)
    if (file.sha256 && sha256 !== file.sha256) throw new MoveStop('checksum_mismatch')
    // Read back from where it went: what is there is what is checked.
    const back = await target.read(item.toKey!)
    const seen = back && (await sha256Of(back.body))

    if (!seen || seen.size !== file.size || seen.sha256 !== sha256)
      throw new MoveStop('checksum_mismatch')
    await swap(ctx, item, file, clock())

    return true
  } catch (error) {
    // A stop the copy asked for wins over what the provider made of it.
    const stop = beat.signal.reason instanceof MoveStop ? beat.signal.reason : error
    const reason = stop instanceof MoveStop ? stop.reason : 'copy_failed'

    if (reason === 'lost') return false
    const at = clock()

    // The leftover is noted in the same write that lets the row go, so its bytes are never out
    // of sight; whoever took the row first (a cancel, a take-over) noted it already.
    await storageMoveItems().updateOne(ours(item), {
      ...settled(item, reason, at, item.attempt),
      ...(wrote
        ? { $push: { leftovers: { key: item.toKey!, after: leftoverAfter(item.startedAt!) } } }
        : {}),
    })
    if (wrote && target && REVOKED.has(reason)) await dropRevoked(target, item, reason)
    else if (wrote && target) await removeUnused(target, item.toKey!).catch(() => undefined)

    return false
  } finally {
    beat.stop()
  }
}

/**
 * Removes the copies that may have landed where nothing uses them, once no writer of them can
 * still publish; a row with none left goes when its move closes.
 */
export async function dropLeftovers(ctx: BotStorageContext, at: Date, limit = 200) {
  const rows = await storageMoveItems()
    .find({ 'leftovers.after': { $lte: at } })
    .limit(limit)
    .toArray()
  let dropped = 0

  for (const row of rows) {
    for (const leftover of row.leftovers ?? []) {
      if (leftover.after > at) continue
      try {
        await removeUnused(await providerFor(ctx, row.to), leftover.key, true)
        await storageMoveItems().updateOne(
          { _id: row._id },
          { $pull: { leftovers: { key: leftover.key } } },
        )
        dropped++
      } catch {
        // Tried again on the next pass.
      }
    }
  }

  return dropped
}
