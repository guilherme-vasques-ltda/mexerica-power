// Uploads that go on where they stopped (MEP-725). An app asks which parts of a file the store
// still needs and sends only those, so a dropped connection costs one part and not the file.
// Announced as `offlineSend.resumeUploads` on /agent/mexerica-queue/capabilities.
import { config } from '@/config'
import { AppError } from '@/lib/errors'
import { loadGroup } from '@/lib/file-transfer/service-shared'
import { getStorageProvider } from '@/lib/storage'
import { fileTransferItems } from '@/models'

import type { TransferScope } from '@/lib/file-transfer/service-shared'
import type { StorageProvider } from '@/lib/storage'
import type { FileTransferItem } from '@/models'

const MIB = 1024 * 1024
/** S3 and R2 refuse parts under 5 MiB, and take at most 1000 in one listing. */
const MIN_PART_BYTES = 8 * MIB
const MAX_PARTS = 1000

export type UploadPart = {
  number: number
  offset: number
  size: number
  /** Absent when the store already holds the part. */
  uploadUrl?: string
}

export type UploadParts = { contentType: string | null; parts: UploadPart[] }

export const partSizeFor = (size: number) =>
  Math.max(MIN_PART_BYTES, Math.ceil(size / MAX_PARTS / MIB) * MIB)

export function planParts(size: number, partSize = partSizeFor(size)) {
  return Array.from({ length: Math.ceil(size / partSize) }, (_, index) => ({
    number: index + 1,
    offset: index * partSize,
    size: Math.min(partSize, size - index * partSize),
  }))
}

const refOf = (item: FileTransferItem) => ({
  bucket: item.bucket,
  region: item.region,
  key: item.objectKey,
})

/** The item's open multipart upload; two callers at once end up on the same one. */
async function openUpload(provider: StorageProvider, item: FileTransferItem, renew = false) {
  if (item.multipart && !renew) return item.multipart
  const multipart = {
    uploadId: await provider.startParts!(item.objectKey, item.contentType),
    partSize: partSizeFor(item.declaredSize),
  }
  const claimed = await fileTransferItems().updateOne(
    {
      _id: item._id,
      ...(item.multipart
        ? { 'multipart.uploadId': item.multipart.uploadId }
        : { multipart: { $exists: false } }),
    },
    { $set: { multipart } },
  )

  if (claimed.matchedCount === 1) return multipart
  await provider.abortParts!(refOf(item), multipart.uploadId)
  const current = await fileTransferItems().findOne({ _id: item._id })

  if (!current?.multipart) throw new AppError(404, 'transfer_not_found', 'File transfer not found')

  return current.multipart
}

/** What is left to send of one file, with a fresh link for each missing part. */
export async function missingParts(
  scope: TransferScope,
  groupId: string,
  itemId: string,
): Promise<UploadParts> {
  if (!config.mexericaOfflineSend)
    throw new AppError(404, 'resumable_upload_disabled', 'This server does not support this')
  const group = await loadGroup(scope, groupId)
  const items = await fileTransferItems().find({ groupId: group._id }).toArray()
  const item = items.find(({ _id }) => _id.toHexString() === itemId)

  // Only who opened the transfer sends its bytes, unlike a read, which its team may do.
  if (!item || group.userId !== scope.userId)
    throw new AppError(404, 'transfer_not_found', 'File transfer not found')
  if (group.admission?.releasedAt)
    throw new AppError(410, 'transfer_expired', 'File transfer has expired')
  const provider = getStorageProvider(scope.teamId.toHexString())
  const { contentType, declaredSize, objectKey } = item
  const whole = () => ({ contentType, parts: planParts(declaredSize) })

  if (item.status === 'ready') return whole()
  const expiry = config.fileTransfer.presignExpirySeconds

  if (!provider.startParts || declaredSize <= MIN_PART_BYTES) {
    const { url } = await provider.presignUpload(objectKey, contentType, expiry, declaredSize)

    return {
      contentType,
      parts: [{ number: 1, offset: 0, size: declaredSize, uploadUrl: url }],
    }
  }
  const ref = refOf(item)
  let upload = await openUpload(provider, item)
  let stored = await provider.listParts!(ref, upload.uploadId)

  if (!stored) {
    // Joined already, or dropped by the store: the object tells which.
    if ((await provider.headObject(ref))?.size === declaredSize) return whole()
    upload = await openUpload(provider, { ...item, multipart: upload }, true)
    stored = []
  }
  const held = new Map(stored.map(({ number, size }) => [number, size]))
  const { uploadId, partSize } = upload

  return {
    contentType,
    parts: await Promise.all(
      planParts(declaredSize, partSize).map(async (part) =>
        held.get(part.number) === part.size
          ? part
          : {
              ...part,
              uploadUrl: (
                await provider.presignPart!(ref, uploadId, part.number, expiry, part.size)
              ).url,
            },
      ),
    ),
  }
}

/** Joins a file's parts once all of them arrived; a file still missing one is left as it is. */
export async function joinParts(provider: StorageProvider, item: FileTransferItem): Promise<void> {
  if (!item.multipart || !provider.listParts) return
  const { uploadId, partSize } = item.multipart
  const stored = await provider.listParts(refOf(item), uploadId)

  if (!stored) return
  const held = new Map(stored.map((part) => [part.number, part]))
  const plan = planParts(item.declaredSize, partSize)

  if (plan.some(({ number, size }) => held.get(number)?.size !== size)) return
  await provider.joinParts!(
    refOf(item),
    uploadId,
    plan.map(({ number }) => held.get(number)!),
  )
}
