// What an S3 store still holds as started and never finished (MEP-1840).
import { ListMultipartUploadsCommand } from '@aws-sdk/client-s3'

import type { OpenUpload } from '@/lib/storage/types'
import type { ListMultipartUploadsCommandOutput, S3Client } from '@aws-sdk/client-s3'

export async function listOpenUploads(
  client: S3Client,
  bucket: string,
  prefix: string,
): Promise<OpenUpload[]> {
  const open: OpenUpload[] = []
  let after: { KeyMarker?: string; UploadIdMarker?: string } | undefined = {}

  while (after) {
    const page: ListMultipartUploadsCommandOutput = await client.send(
      new ListMultipartUploadsCommand({ Bucket: bucket, Prefix: prefix, ...after }),
    )

    for (const { Key, UploadId, Initiated } of page.Uploads ?? [])
      if (Key && UploadId && Initiated)
        open.push({ key: Key, uploadId: UploadId, startedAt: Initiated })
    after =
      page.IsTruncated && page.NextKeyMarker
        ? { KeyMarker: page.NextKeyMarker, UploadIdMarker: page.NextUploadIdMarker }
        : undefined
  }

  return open
}
