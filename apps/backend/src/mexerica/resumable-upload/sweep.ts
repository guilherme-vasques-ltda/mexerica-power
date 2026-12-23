// Drops the parts of files that never finished uploading (MEP-1840). A cancelled, expired or
// erased transfer leaves only its parts in the store, where no row points at them any more, so
// the store itself is asked what is still open.
import { ObjectId } from 'mongodb'

import { config } from '@/config'
import { logEvent } from '@/lib/observability'
import { getStorageProvider } from '@/lib/storage'
import { fileTransferItems } from '@/models'

import type { StorageProvider } from '@/lib/storage'

const PREFIX = 'transfers/'
/** transfers/<team>/<group>/<item>, as `objectKey` in lib/file-transfer/service-shared.ts writes it. */
const TRANSFER_KEY = /^transfers\/[\da-f]{24}\/[\da-f]{24}\/([\da-f]{24})$/
const SWEEP_EVERY_MS = 60 * 60_000
const FIRST_AFTER_MS = 2 * 60_000

/**
 * Aborts every upload older than a transfer lives, unless a transfer kept past that still uses it.
 * The age alone protects uploads of another server on the same bucket. Returns how many went.
 */
export async function dropUnfinishedUploads(provider: StorageProvider, now = new Date()) {
  if (!provider.openUploads || !provider.abortParts) return 0
  const before = now.getTime() - config.fileTransfer.ttlSeconds * 1000
  const old = (await provider.openUploads(PREFIX)).flatMap((upload) => {
    const itemId = TRANSFER_KEY.exec(upload.key)?.[1]

    return itemId && upload.startedAt.getTime() < before ? [{ ...upload, itemId }] : []
  })

  if (old.length === 0) return 0
  const live = await fileTransferItems()
    .find(
      { _id: { $in: old.map(({ itemId }) => new ObjectId(itemId)) }, expiresAt: { $gt: now } },
      { projection: { _id: 1 } },
    )
    .toArray()
  const used = new Set(live.map(({ _id }) => _id.toHexString()))
  let dropped = 0
  let failed = 0

  for (const { key, uploadId, itemId } of old) {
    if (used.has(itemId)) continue
    try {
      await provider.abortParts({ bucket: provider.bucket, region: provider.region, key }, uploadId)
      dropped++
    } catch {
      failed++
    }
  }
  if (dropped || failed)
    logEvent(failed ? 'warn' : 'info', 'mexerica.unfinished_uploads.swept', { dropped, failed })

  return dropped
}

/** Sweeps every hour on a server with a transfer store. Returns a stop function. */
export function startUnfinishedUploadSweep(): () => void {
  let running = false
  const tick = async () => {
    if (running || !config.fileTransfer.s3.bucket) return
    running = true
    try {
      await dropUnfinishedUploads(getStorageProvider())
    } catch (error) {
      // Such as AccessDenied, when the key may not list uploads.
      const reason = error instanceof Error ? error.name : 'unknown'

      logEvent('warn', 'mexerica.unfinished_uploads.failed', { reason })
    } finally {
      running = false
    }
  }
  const first = setTimeout(() => void tick(), FIRST_AFTER_MS)
  const timer = setInterval(() => void tick(), SWEEP_EVERY_MS)

  first.unref()
  timer.unref()

  return () => {
    clearTimeout(first)
    clearInterval(timer)
  }
}
