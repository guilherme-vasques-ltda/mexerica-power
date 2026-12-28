import { GetObjectCommand } from '@aws-sdk/client-s3'

import type { S3Client } from '@aws-sdk/client-s3'

const TEXT_PREVIEW_LIMIT = 256 * 1024

export type ObjectTextPreview = {
  text: string
  truncated: boolean
  size: number
  contentType: string | null
}

/** The first bytes of an object on S3 or an S3-compatible store, decoded as text. */
export async function previewObjectText(
  s3: S3Client,
  bucket: string,
  key: string,
): Promise<ObjectTextPreview> {
  const out = await s3.send(
    new GetObjectCommand({
      Bucket: bucket,
      Key: key,
      Range: `bytes=0-${String(TEXT_PREVIEW_LIMIT - 1)}`,
    }),
  )

  const body = out.Body

  if (!body) {
    return { text: '', truncated: false, size: 0, contentType: out.ContentType ?? null }
  }

  // AWS SDK v3 returns a Body that supports transformToByteArray() in both
  // Node/Bun and browser runtimes. We use TextDecoder with fatal:false so
  // binary content yields replacement chars rather than throwing.
  const bytes = await (
    body as { transformToByteArray: () => Promise<Uint8Array> }
  ).transformToByteArray()
  const text = new TextDecoder('utf-8', { fatal: false }).decode(bytes)

  // ContentRange (when present from a 206 Partial Content) is "bytes 0-N/total".
  let fullSize = out.ContentLength ?? bytes.length
  const range = out.ContentRange

  if (range) {
    const total = range.split('/')[1]
    const parsed = total && total !== '*' ? Number(total) : NaN

    if (Number.isFinite(parsed)) fullSize = parsed
  }

  return {
    text,
    truncated: bytes.length < fullSize,
    size: fullSize,
    contentType: out.ContentType ?? null,
  }
}
