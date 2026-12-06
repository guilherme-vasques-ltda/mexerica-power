// What an erasure leaves to someone else, written on its receipt (MEP-180).
import { db } from '@/lib/db'

/**
 * Files Mexerica wrote to a bucket of the team or person were deleted; older versions, copies and
 * the bucket itself stay with whoever owns it. A stable code: whatever shows a receipt translates it.
 */
export const OWN_BUCKETS_KEPT_BY_OWNER = 'own_buckets_kept_by_owner'

/** Written before the buckets' rows go, so no later failure or retry can lose it. */
export async function noteOwnBuckets(key: string, buckets: unknown[]) {
  if (!buckets.length) return
  await db()
    .collection<{ _id: string; notes?: string[] }>('mexerica_data_erasures')
    .updateOne({ _id: key }, { $addToSet: { notes: OWN_BUCKETS_KEPT_BY_OWNER } }, { upsert: true })
}

/**
 * The erased data had files on a person's computer (under ~/.mexerica/storage): those it was off
 * for stay there; only their records went. Written before any of them goes. A stable code, like
 * the one above.
 */
export const DEVICE_FILES_KEPT_BY_OWNER = 'device_files_kept_by_owner'

export async function noteDeviceFiles(key: string, kept: number) {
  if (!kept) return
  await db()
    .collection<{ _id: string; notes?: string[] }>('mexerica_data_erasures')
    .updateOne({ _id: key }, { $addToSet: { notes: DEVICE_FILES_KEPT_BY_OWNER } }, { upsert: true })
}
