import { createHash, randomUUID } from 'node:crypto'

import {
  CreateBucketCommand,
  HeadObjectCommand,
  PutObjectCommand,
  S3Client,
} from '@aws-sdk/client-s3'
import { getSignedUrl } from '@aws-sdk/s3-request-presigner'
import { expect, test } from 'bun:test'

const endpoint = 'http://127.0.0.1:29090'
const good = 'data'
const bad = 'swap'
const digest = (value: string) => createHash('sha256').update(value).digest('base64')

function fixtureClient() {
  return new S3Client({
    region: 'us-east-1',
    endpoint,
    forcePathStyle: true,
    maxAttempts: 1,
    credentials: { accessKeyId: 'fixture-access-key', secretAccessKey: 'fixture-test-key-only' },
  })
}

test.skipIf(process.env.TEST_UPLOAD_STORAGE_FIXTURE !== '1')(
  'local storage rejects different bytes and provides an exact receipt for the first write',
  async () => {
    const client = fixtureClient()
    const Key = randomUUID()
    const checksum = digest(good)
    const bucket = `transfer-fixture-${Key}`

    try {
      await client.send(new CreateBucketCommand({ Bucket: bucket }))
      const target = { Bucket: bucket, Key }
      const url = await getSignedUrl(
        client,
        new PutObjectCommand({
          ...target,
          ContentLength: good.length,
          ChecksumSHA256: checksum,
          IfNoneMatch: '*',
        }),
        {
          expiresIn: 300,
          unhoistableHeaders: new Set(['x-amz-checksum-sha256']),
          signableHeaders: new Set(['content-length', 'if-none-match', 'x-amz-checksum-sha256']),
        },
      )
      const headers = {
        'Content-Length': String(good.length),
        'x-amz-checksum-sha256': checksum,
        'If-None-Match': '*',
      }
      const put = (body: string) => fetch(url, { method: 'PUT', body, headers, redirect: 'error' })

      expect(new URL(url).searchParams.get('X-Amz-SignedHeaders')?.split(';')).toEqual(
        expect.arrayContaining(['content-length', 'if-none-match', 'x-amz-checksum-sha256']),
      )
      const tampered = await put(bad)

      expect(tampered.ok).toBe(false)
      expect((await put(good)).ok).toBe(true)
      expect((await put(good)).ok).toBe(false)
      const receipt = await client.send(
        new HeadObjectCommand({ ...target, ChecksumMode: 'ENABLED' }),
      )

      expect(receipt).toMatchObject({ ContentLength: good.length, ChecksumSHA256: checksum })
    } finally {
      client.destroy()
    }
  },
)
