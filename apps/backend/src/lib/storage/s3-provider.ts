// Modified by Guilherme Vasques Ltda for Mexerica. See NOTICE.
// Zeabur-owned S3 implementation of StorageProvider. Uses a dedicated static
// credential pair scoped to the transfer bucket — NOT the BYOS connector role
// (that assumes customer roles for customer buckets).

import {
  AbortMultipartUploadCommand,
  CompleteMultipartUploadCommand,
  CopyObjectCommand,
  CreateMultipartUploadCommand,
  ListPartsCommand,
  UploadPartCommand,
  PutObjectCommand,
  GetObjectCommand,
  HeadObjectCommand,
  DeleteObjectCommand,
} from '@aws-sdk/client-s3'
import { getSignedUrl } from '@aws-sdk/s3-request-presigner'
import { ConfiguredRetryStrategy } from '@smithy/util-retry'

import { contentDisposition } from './content-headers'
import { makeS3Client } from './s3-client'

import type {
  PresignedUrl,
  StorageObjectHead,
  StorageObjectRef,
  StorageProvider,
  StoredPart,
} from './types'
import type { S3Client } from '@aws-sdk/client-s3'

import { config } from '@/config'
import { AppError } from '@/lib/errors'
import { listOpenUploads } from '@/mexerica/resumable-upload/open-uploads'

export class S3StorageProvider implements StorageProvider {
  readonly id = 's3'
  readonly bucket: string
  readonly region: string
  private readonly client: S3Client
  // Signs the URLs clients fetch; differs from `client` only in its endpoint.
  private readonly presigner: S3Client

  private constructor(client: S3Client, presigner: S3Client, bucket: string, region: string) {
    this.client = client
    this.presigner = presigner
    this.bucket = bucket
    this.region = region
  }

  // Throws a clear 503 when the transfer store isn't configured rather than
  // failing deep inside the AWS SDK.
  static fromConfig(): S3StorageProvider {
    const { bucket, region, accessKeyId, secretAccessKey, endpoint, publicEndpoint } =
      config.fileTransfer.s3

    if (!bucket || !accessKeyId || !secretAccessKey) {
      throw new AppError(
        503,
        'file_transfer_unconfigured',
        'File transfer storage is not configured on this server',
      )
    }
    // A signed URL is fetched by the phone, the desktop and the bot's computer, never by this
    // server: it must carry an address those devices can resolve. When the backend's own endpoint
    // is an internal name (a compose service), the public one is required rather than guessed —
    // a missing public endpoint here is the failure the MEP-392 diagnosis recorded.
    if (endpoint && !publicEndpoint && isInternalEndpoint(endpoint)) {
      throw new AppError(
        503,
        'file_transfer_unconfigured',
        'File transfer storage is not configured on this server',
      )
    }

    const clientAt = (url: string | undefined) =>
      makeS3Client({
        region,
        accessKeyId,
        secretAccessKey,
        endpoint: url,
        requestChecksumCalculation: 'WHEN_REQUIRED',
        // A silent connection fails its attempt, so the next one runs on a new connection.
        idleTimeoutMs: 2_000,
        // Waits 0.2, 0.4, 0.8 and 1.6 s, whatever the store answers: long enough
        // for a brief 502/503, and short of the caller's request timeout.
        retryStrategy: new ConfiguredRetryStrategy(5, (retry: number) => 100 * 2 ** retry),
      })

    return new S3StorageProvider(
      clientAt(endpoint),
      clientAt(publicEndpoint ?? endpoint),
      bucket,
      region,
    )
  }

  async presignUpload(
    key: string,
    contentType: string | null,
    expiresInSeconds: number,
    size: number,
  ): Promise<PresignedUrl> {
    const url = await getSignedUrl(
      this.presigner,
      new PutObjectCommand({
        Bucket: this.bucket,
        Key: key,
        ContentLength: size,
        ...(contentType ? { ContentType: contentType } : {}),
      }),
      { expiresIn: expiresInSeconds, signableHeaders: new Set(['content-length']) },
    )

    return { url, expiresAt: new Date(Date.now() + expiresInSeconds * 1000) }
  }

  async presignDownload(
    ref: StorageObjectRef,
    downloadFileName: string,
    expiresInSeconds: number,
    contentType?: string,
  ): Promise<PresignedUrl> {
    const url = await getSignedUrl(
      this.presigner,
      new GetObjectCommand({
        Bucket: ref.bucket,
        Key: ref.key,
        ResponseContentDisposition: contentDisposition(downloadFileName),
        ...(contentType ? { ResponseContentType: contentType } : {}),
      }),
      { expiresIn: expiresInSeconds },
    )

    return { url, expiresAt: new Date(Date.now() + expiresInSeconds * 1000) }
  }

  async headObject(ref: StorageObjectRef): Promise<StorageObjectHead | null> {
    try {
      const out = await this.client.send(
        new HeadObjectCommand({ Bucket: ref.bucket, Key: ref.key }),
      )

      return {
        size: out.ContentLength ?? 0,
        contentType: out.ContentType ?? null,
      }
    } catch (err) {
      if (isNotFound(err)) return null
      throw err
    }
  }

  async deleteObject(ref: StorageObjectRef): Promise<void> {
    await this.client.send(new DeleteObjectCommand({ Bucket: ref.bucket, Key: ref.key }))
  }

  // Mexerica (MEP-796): copies the object onto itself, so the bucket lifecycle rule counts its
  // age from now. Content and type are kept; only the stored date changes.
  async refreshObject(ref: StorageObjectRef): Promise<void> {
    const head = await this.headObject(ref)

    if (!head) throw new AppError(410, 'transfer_expired', 'File transfer has expired')
    await this.client.send(
      new CopyObjectCommand({
        Bucket: ref.bucket,
        Key: ref.key,
        CopySource: `${ref.bucket}/${encodeURIComponent(ref.key).replace(/%2F/g, '/')}`,
        MetadataDirective: 'REPLACE',
        ...(head.contentType ? { ContentType: head.contentType } : {}),
        Metadata: { 'mexerica-retained-at': new Date().toISOString() },
      }),
    )
  }

  // Mexerica (MEP-725): uploads in parts, so a dropped connection goes on where it stopped.
  async startParts(key: string, contentType: string | null): Promise<string> {
    const { UploadId } = await this.client.send(
      new CreateMultipartUploadCommand({
        Bucket: this.bucket,
        Key: key,
        ...(contentType ? { ContentType: contentType } : {}),
      }),
    )

    if (!UploadId) throw new AppError(503, 'file_transfer_unavailable', 'Storage refused the file')

    return UploadId
  }

  async presignPart(
    ref: StorageObjectRef,
    uploadId: string,
    number: number,
    expiresInSeconds: number,
    size: number,
  ): Promise<PresignedUrl> {
    const url = await getSignedUrl(
      this.presigner,
      new UploadPartCommand({
        Bucket: ref.bucket,
        Key: ref.key,
        UploadId: uploadId,
        PartNumber: number,
        ContentLength: size,
      }),
      { expiresIn: expiresInSeconds, signableHeaders: new Set(['content-length']) },
    )

    return { url, expiresAt: new Date(Date.now() + expiresInSeconds * 1000) }
  }

  async listParts(ref: StorageObjectRef, uploadId: string): Promise<StoredPart[] | null> {
    try {
      const { Parts = [] } = await this.client.send(
        new ListPartsCommand({
          Bucket: ref.bucket,
          Key: ref.key,
          UploadId: uploadId,
          MaxParts: 1000,
        }),
      )

      return Parts.flatMap(({ PartNumber, Size, ETag }) =>
        PartNumber && ETag ? [{ number: PartNumber, size: Size ?? 0, etag: ETag }] : [],
      )
    } catch (err) {
      if (isNotFound(err)) return null
      throw err
    }
  }

  async joinParts(ref: StorageObjectRef, uploadId: string, parts: StoredPart[]): Promise<void> {
    try {
      await this.client.send(
        new CompleteMultipartUploadCommand({
          Bucket: ref.bucket,
          Key: ref.key,
          UploadId: uploadId,
          MultipartUpload: {
            Parts: parts.map(({ number, etag }) => ({ PartNumber: number, ETag: etag })),
          },
        }),
      )
    } catch (err) {
      if (!isNotFound(err)) throw err
    }
  }

  async abortParts(ref: StorageObjectRef, uploadId: string): Promise<void> {
    await this.client
      .send(
        new AbortMultipartUploadCommand({ Bucket: ref.bucket, Key: ref.key, UploadId: uploadId }),
      )
      .catch((err: unknown) => {
        if (!isNotFound(err)) throw err
      })
  }

  openUploads = (prefix: string) => listOpenUploads(this.client, this.bucket, prefix)
}

function isNotFound(err: unknown): boolean {
  if (typeof err !== 'object' || err === null) return false
  const e = err as { name?: string; $metadata?: { httpStatusCode?: number } }

  return e.name === 'NotFound' || e.name === 'NoSuchUpload' || e.$metadata?.httpStatusCode === 404
}

/** True for an endpoint only this server's own network can resolve: a bare service name
 * (no dot), loopback, or a private/link-local IP literal. A public host or a public IP is not. */
function isInternalEndpoint(endpoint: string): boolean {
  let host: string

  try {
    host = new URL(endpoint).hostname.toLowerCase()
  } catch {
    return false
  }
  if (host === 'localhost' || host.endsWith('.localhost') || host.endsWith('.local')) return true
  if (!host.includes('.')) return true
  const v4 = /^(\d+)\.(\d+)\.(\d+)\.(\d+)$/u.exec(host)

  if (v4) {
    const a = Number(v4[1])
    const b = Number(v4[2])

    return (
      a === 10 ||
      a === 127 ||
      (a === 172 && b >= 16 && b <= 31) ||
      (a === 192 && b === 168) ||
      (a === 169 && b === 254) ||
      a === 0
    )
  }

  return false
}
