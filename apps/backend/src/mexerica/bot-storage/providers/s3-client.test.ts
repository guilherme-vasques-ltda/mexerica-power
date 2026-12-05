import { HeadObjectCommand } from '@aws-sdk/client-s3'
import { afterEach, describe, expect, test } from 'bun:test'

import { bucketClient } from './s3'

const options = {
  kind: 's3' as const,
  bucket: 'pessoa',
  region: 'us-east-1',
  accessKeyId: 'AKIDEXAMPLE',
  secretAccessKey: 'secret',
}
const saved = { ...process.env }

afterEach(() => {
  delete process.env.AWS_ENDPOINT_URL
  delete process.env.AWS_ENDPOINT_URL_S3
  Object.assign(process.env, saved)
})

/** The request the client would send, stopped before anything leaves. */
async function built(client: ReturnType<typeof bucketClient>) {
  let seen: { protocol?: string; hostname?: string } = {}

  client.middlewareStack.add(
    (next) => async (args) => {
      seen = args.request as typeof seen
      throw new Error('stopped')
    },
    { step: 'finalizeRequest', name: 'testStop', priority: 'low' },
  )
  await client.send(new HeadObjectCommand({ Bucket: 'pessoa', Key: 'k' })).catch(() => {})

  return seen
}

describe('a person bucket client', () => {
  test('ignores an endpoint set for the whole process and calls AWS over https', async () => {
    process.env.AWS_ENDPOINT_URL = 'http://127.0.0.1:1'
    process.env.AWS_ENDPOINT_URL_S3 = 'http://127.0.0.1:1'
    const seen = await built(bucketClient({ ...options, lookup: 'system' }))

    expect(seen.protocol).toBe('https:')
    expect(seen.hostname).toBe('pessoa.s3.us-east-1.amazonaws.com')
  })

  test('keeps the domain of the region partition, China included', async () => {
    process.env.AWS_ENDPOINT_URL_S3 = 'http://127.0.0.1:1'
    const seen = await built(bucketClient({ ...options, region: 'cn-north-1', lookup: 'system' }))

    expect(seen.protocol).toBe('https:')
    expect(seen.hostname).toBe('pessoa.s3.cn-north-1.amazonaws.com.cn')
  })

  test('refuses to send when the request no longer uses the endpoint scheme', async () => {
    const client = bucketClient({ ...options, lookup: 'system' })

    client.middlewareStack.add(
      (next) => async (args) => {
        ;(args.request as { protocol?: string }).protocol = 'http:'

        return next(args)
      },
      { step: 'build', name: 'testDowngrade' },
    )

    await expect(
      client.send(new HeadObjectCommand({ Bucket: 'pessoa', Key: 'k' })),
    ).rejects.toThrow('Refused a bucket request over http:')
  })
})
