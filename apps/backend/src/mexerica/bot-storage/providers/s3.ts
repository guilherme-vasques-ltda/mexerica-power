import { createHash } from 'node:crypto'
import http from 'node:http'
import https from 'node:https'
import { Readable } from 'node:stream'

import {
  DeleteObjectCommand,
  GetObjectCommand,
  HeadObjectCommand,
  ListObjectVersionsCommand,
  NoSuchKey,
  PutObjectCommand,
  S3Client,
  S3ServiceException,
} from '@aws-sdk/client-s3'

import { StorageSizeError } from '../provider'
import { bucketLookup } from './bucket-lookup'

import type { BotStorageProvider } from '../provider'
import type { LookupFunction } from 'node:net'

const R2_HOST = /^[a-z0-9]+(?:\.[a-z]+)?\.r2\.cloudflarestorage\.com$/u
const KEY = /^mexerica\/v1(?:\/[A-Za-z0-9_-]{1,128}){4}$/u

export type S3BucketOptions = {
  kind: 's3' | 'managed'
  bucket: string
  region: string
  /** Empty for AWS itself; anything else is called with path-style addressing. */
  endpoint?: string
  accessKeyId: string
  secretAccessKey: string
  /**
   * How the host is resolved. Every connection is checked and refused when it lands on a private,
   * loopback or metadata address, an endpoint the operator listed included; 'system' is for tests.
   */
  lookup?: LookupFunction | 'system'
}

const personBucket = bucketLookup()
let regions: S3Client | undefined

/** The SDK's own address for an AWS region, so each partition (China included) keeps its domain. */
function awsEndpoint(region: string): string {
  regions ??= new S3Client({ region: 'us-east-1' })

  return regions.config.endpointProvider({
    Region: region,
    UseFIPS: false,
    UseDualStack: false,
    Accelerate: false,
    ForcePathStyle: false,
    UseGlobalEndpoint: false,
  }).url.origin
}

/** A client that never follows a redirect and only connects to addresses its lookup allowed. */
export function bucketClient(options: S3BucketOptions): S3Client {
  const lookup = options.lookup === 'system' ? undefined : (options.lookup ?? personBucket)
  const agent = { keepAlive: true, maxSockets: 16, ...(lookup ? { lookup } : {}) }
  // Always given, so no endpoint set for the whole process (environment, AWS config) is used.
  const endpoint = options.endpoint || awsEndpoint(options.region)
  const scheme = new URL(endpoint).protocol
  const client = new S3Client({
    region: options.region,
    credentials: { accessKeyId: options.accessKeyId, secretAccessKey: options.secretAccessKey },
    requestChecksumCalculation: 'WHEN_REQUIRED',
    responseChecksumValidation: 'WHEN_REQUIRED',
    maxAttempts: 2,
    endpoint,
    ...(options.endpoint ? { forcePathStyle: true } : {}),
    requestHandler: {
      httpAgent: new http.Agent(agent),
      httpsAgent: new https.Agent(agent),
      connectionTimeout: 10_000,
      requestTimeout: 120_000,
    },
  })

  client.middlewareStack.add(
    (next) => async (args) => {
      const sent = (args.request as { protocol?: string }).protocol

      if (sent !== scheme)
        throw new Error(`Refused a bucket request over ${sent ?? 'an unknown scheme'}`)

      return next(args)
    },
    { step: 'finalizeRequest', name: 'mexericaSameScheme', priority: 'low' },
  )

  return client
}

function missing(error: unknown): boolean {
  return (
    error instanceof NoSuchKey ||
    (error instanceof S3ServiceException && error.$metadata.httpStatusCode === 404)
  )
}

/** Files in a bucket: the person's own (s3) or ours (managed). Keys stay under mexerica/v1/. */
export class S3BucketProvider implements BotStorageProvider {
  readonly kind: 's3' | 'managed'
  private readonly bucket: string
  private readonly client: S3Client
  /** Deleting there is final and seen at once (Cloudflare R2), so the object gone is all of it. */
  private readonly keepsNoVersions: boolean

  constructor(options: S3BucketOptions, client: S3Client = bucketClient(options)) {
    this.kind = options.kind
    this.bucket = options.bucket
    this.client = client
    this.keepsNoVersions =
      !!options.endpoint &&
      new URL(options.endpoint).protocol === 'https:' &&
      R2_HOST.test(new URL(options.endpoint).hostname)
  }

  private key(key: string): string {
    if (!KEY.test(key)) throw new Error('invalid storage key')

    return key
  }

  async write(key: string, body: ReadableStream<Uint8Array>, size: number, signal?: AbortSignal) {
    const target = this.key(key)
    const hash = createHash('sha256')
    const stop = new AbortController()
    let received = 0

    // A body that turns out longer or shorter than declared stops the upload instead of
    // failing inside the HTTP client, which would leave the request waiting for bytes.
    // The last declared bytes go only once the body is seen to end there, so a longer body never
    // hands the server the full length it would store.
    async function* counted() {
      const chunks = (body as AsyncIterable<Uint8Array>)[Symbol.asyncIterator]()
      let ended = false

      try {
        for (;;) {
          const next = await chunks.next()

          if (next.done) {
            ended = true
            break
          }
          received += next.value.byteLength
          if (received > size) break
          hash.update(next.value)
          if (received === size) {
            let more = await chunks.next()

            while (!more.done && more.value.byteLength === 0) more = await chunks.next()
            ended = !!more.done
            if (!more.done) {
              received += more.value.byteLength
              break
            }
          }
          yield next.value
        }
      } finally {
        // Stopping early, the body is released as `for await` would.
        if (!ended) await chunks.return?.()
      }
      if (received !== size) stop.abort()
    }

    const stream = Readable.from(counted())

    // A body that fails stops the upload through `stop`; its error must not go unheard.
    stream.on('error', () => stop.abort())
    try {
      await this.client.send(
        new PutObjectCommand({
          Bucket: this.bucket,
          Key: target,
          Body: stream,
          ContentLength: size,
          ContentType: 'application/octet-stream',
        }),
        { abortSignal: signal ? AbortSignal.any([stop.signal, signal]) : stop.signal },
      )
      if (received !== size) throw new StorageSizeError()
      signal?.throwIfAborted()
    } catch (error) {
      await this.remove(target).catch(() => {})
      if (received !== size) throw new StorageSizeError()
      throw error
    }

    return { sha256: hash.digest('hex') }
  }

  async read(key: string) {
    try {
      const object = await this.client.send(
        new GetObjectCommand({ Bucket: this.bucket, Key: this.key(key) }),
      )

      if (!object.Body) return null

      return { body: object.Body.transformToWebStream(), size: object.ContentLength ?? 0 }
    } catch (error) {
      if (missing(error)) return null
      throw error
    }
  }

  /**
   * Resolves only once the key is gone. A versioned bucket keeps the old bytes behind a plain
   * delete, so every version of this exact key goes. Where the server has no versions API, the
   * object is deleted and seen gone: on R2, which keeps no versions, or in a person's own bucket,
   * whose older versions and copies stay with its owner. The operator's bucket elsewhere holds the
   * record, as does anything else (no permission, a version that stays, a retention lock).
   */
  async remove(key: string) {
    const target = this.key(key)
    const versions = await this.versions(target)

    if (versions === null) {
      if (this.kind === 'managed' && !this.keepsNoVersions)
        throw new Error('storage bucket cannot list object versions')
      try {
        await this.client.send(new DeleteObjectCommand({ Bucket: this.bucket, Key: target }))
      } catch (error) {
        if (!missing(error)) throw error
      }
      try {
        await this.client.send(new HeadObjectCommand({ Bucket: this.bucket, Key: target }))
      } catch (error) {
        if (missing(error)) return
        throw error
      }
      throw new Error('storage object still present after delete')
    }
    for (const VersionId of versions)
      await this.client.send(
        new DeleteObjectCommand({ Bucket: this.bucket, Key: target, VersionId }),
      )
    if ((await this.versions(target))?.length !== 0)
      throw new Error('storage object version still kept')
  }

  /** Every version and delete marker of exactly this key, or null where the server has no versions. */
  private async versions(target: string): Promise<string[] | null> {
    const ids: string[] = []
    let KeyMarker: string | undefined
    let VersionIdMarker: string | undefined

    try {
      for (;;) {
        const page = await this.client.send(
          new ListObjectVersionsCommand({
            Bucket: this.bucket,
            Prefix: target,
            KeyMarker,
            VersionIdMarker,
          }),
        )

        for (const entry of [...(page.Versions ?? []), ...(page.DeleteMarkers ?? [])])
          if (entry.Key === target && entry.VersionId) ids.push(entry.VersionId)
        if (!page.IsTruncated) return ids
        KeyMarker = page.NextKeyMarker
        VersionIdMarker = page.NextVersionIdMarker
      }
    } catch (error) {
      if (error instanceof S3ServiceException && error.$metadata.httpStatusCode === 501) return null
      // A person's bucket its owner deleted keeps nothing of ours: a bucket goes only once empty.
      if (
        this.kind !== 'managed' &&
        error instanceof S3ServiceException &&
        error.name === 'NoSuchBucket'
      )
        return []
      throw error
    }
  }
}
