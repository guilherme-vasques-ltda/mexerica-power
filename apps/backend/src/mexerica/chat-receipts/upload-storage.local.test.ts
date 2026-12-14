import { createHash, randomUUID } from 'node:crypto'

import {
  CreateBucketCommand,
  HeadObjectCommand,
  PutObjectCommand,
  S3Client,
} from '@aws-sdk/client-s3'
import { getSignedUrl } from '@aws-sdk/s3-request-presigner'
import { expect, test } from 'bun:test'

import { resolveUploadTicket, uploadDecision } from './upload-contract'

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
      const scope = {
        account: 'fixture',
        owner: 'fixture',
        team: 'fixture-team',
        conversation: 'fixture-chat',
      }
      const part = {
        scope,
        key: Key,
        group: 'group',
        part: 'part',
        phase: 'pending' as const,
        intent: { length: good.length, sha256: Buffer.from(checksum, 'base64').toString('hex') },
        attempts: 1,
        ticketUntil: 1000,
        expiresAt: 5000,
      }
      const call = {
        scope,
        key: Key,
        group: part.group,
        part: part.part,
        now: 1200,
        access: {
          member: true,
          conversation: true,
          accountActive: true,
          teamActive: true,
          signedIn: true,
        },
        caps: { client: 1, server: 1, signedChecksum: true, verifiedRead: true },
      }

      expect(uploadDecision(part, call)).toEqual({ status: 'verify_only' })
      const recovered = resolveUploadTicket(part, call, {
        type: 'present',
        ticketAttempt: 1,
        observedAt: call.now,
        length: receipt.ContentLength,
        sha256:
          receipt.ChecksumSHA256 && Buffer.from(receipt.ChecksumSHA256, 'base64').toString('hex'),
      })

      expect(recovered).toMatchObject({ phase: 'confirmed', attempts: 1 })
      expect(uploadDecision(recovered!, call)).toEqual({
        status: 'confirmed',
        group: part.group,
        part: part.part,
      })
    } finally {
      client.destroy()
    }
  },
)
