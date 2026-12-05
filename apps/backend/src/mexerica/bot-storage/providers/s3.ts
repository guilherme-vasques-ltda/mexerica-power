import { createHash } from 'node:crypto'
import http from 'node:http'
import https from 'node:https'
import { Readable } from 'node:stream'

import {
  DeleteObjectCommand,
  GetObjectCommand,
  NoSuchKey,
  PutObjectCommand,
  S3Client,
  S3ServiceException,
} from '@aws-sdk/client-s3'

import { StorageSizeError } from '../provider'
import { bucketLookup } from './bucket-lookup'

import type { BotStorageProvider } from '../provider'
import type { LookupFunction } from 'node:net'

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

  constructor(options: S3BucketOptions, client: S3Client = bucketClient(options)) {
    this.kind = options.kind
    this.bucket = options.bucket
    this.client = client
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
    async function* counted() {
      for await (const chunk of body as AsyncIterable<Uint8Array>) {
        received += chunk.byteLength
        if (received > size) break
        hash.update(chunk)
        yield chunk
      }
      if (received !== size) stop.abort()
    }

    try {
      await this.client.send(
        new PutObjectCommand({
          Bucket: this.bucket,
          Key: target,
          Body: Readable.from(counted()),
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

  async remove(key: string) {
    try {
      await this.client.send(new DeleteObjectCommand({ Bucket: this.bucket, Key: this.key(key) }))
    } catch (error) {
      if (!missing(error)) throw error
    }
  }
}
