import { expect, test } from 'bun:test'

import { listOpenUploads } from './open-uploads'

import type { S3Client } from '@aws-sdk/client-s3'

test('every page of open uploads is read, from where the last one ended', async () => {
  const Initiated = new Date()
  const asked: unknown[] = []
  const pages = [
    {
      IsTruncated: true,
      NextKeyMarker: 'k1',
      NextUploadIdMarker: 'u1',
      Uploads: [{ Key: 'k1', UploadId: 'u1', Initiated }],
    },
    { IsTruncated: false, Uploads: [{ Key: 'k2', UploadId: 'u2', Initiated }] },
  ]
  const client = {
    send: async ({ input }: { input: unknown }) => {
      asked.push(input)

      return pages[asked.length - 1]
    },
  } as unknown as S3Client

  expect(await listOpenUploads(client, 'b', 'p/')).toEqual([
    { key: 'k1', uploadId: 'u1', startedAt: Initiated },
    { key: 'k2', uploadId: 'u2', startedAt: Initiated },
  ])
  expect(asked).toEqual([
    { Bucket: 'b', Prefix: 'p/' },
    { Bucket: 'b', Prefix: 'p/', KeyMarker: 'k1', UploadIdMarker: 'u1' },
  ])
})
