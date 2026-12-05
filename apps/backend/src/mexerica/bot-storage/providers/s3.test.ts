import {
  CreateBucketCommand,
  ListObjectVersionsCommand,
  PutBucketVersioningCommand,
  S3Client,
  S3ServiceException,
} from '@aws-sdk/client-s3'
import { beforeAll, describe, expect, test } from 'bun:test'

import { connectionTarget } from '../connection-target'
import { StorageSizeError } from '../provider'

import { S3BucketProvider } from './s3'

// An S3-compatible server for the tests (MinIO or the like), e.g.
// TEST_BOT_STORAGE_S3_ENDPOINT=http://127.0.0.1:9000 with its keys in
// TEST_BOT_STORAGE_S3_ACCESS_KEY_ID and TEST_BOT_STORAGE_S3_SECRET_ACCESS_KEY.
const endpoint = process.env.TEST_BOT_STORAGE_S3_ENDPOINT
const accessKeyId = process.env.TEST_BOT_STORAGE_S3_ACCESS_KEY_ID ?? ''
const secretAccessKey = process.env.TEST_BOT_STORAGE_S3_SECRET_ACCESS_KEY ?? ''
const bucket = `mexerica-test-${crypto.randomUUID().slice(0, 8)}`
const key = `mexerica/v1/team/bot/space/${crypto.randomUUID()}`
const stream = (text: string) => new Blob([text]).stream()
const options = {
  kind: 's3' as const,
  bucket,
  region: 'us-east-1',
  endpoint,
  accessKeyId,
  secretAccessKey,
  lookup: 'system' as const,
}

describe.skipIf(!endpoint)('a bucket on an S3-compatible server', () => {
  const bucketProvider = new S3BucketProvider(options)

  beforeAll(async () => {
    const admin = new S3Client({
      region: 'us-east-1',
      endpoint,
      forcePathStyle: true,
      credentials: { accessKeyId, secretAccessKey },
    })

    await admin.send(new CreateBucketCommand({ Bucket: bucket }))
  })

  test('stores, reads and removes the exact bytes', async () => {
    const { sha256 } = await bucketProvider.write(key, stream('olá'), Buffer.byteLength('olá'))

    expect(sha256).toBe(new Bun.CryptoHasher('sha256').update('olá').digest('hex'))
    const stored = await bucketProvider.read(key)

    expect(stored?.size).toBe(4)
    expect(await new Response(stored?.body).text()).toBe('olá')
    await bucketProvider.remove(key)
    expect(await bucketProvider.read(key)).toBeNull()
    await bucketProvider.remove(key)
  })

  test('keeps nothing when the body is longer or shorter than declared', async () => {
    const other = `mexerica/v1/team/bot/space/${crypto.randomUUID()}`

    await expect(bucketProvider.write(other, stream('abcdef'), 3)).rejects.toBeInstanceOf(
      StorageSizeError,
    )
    await expect(bucketProvider.write(other, stream('ab'), 3)).rejects.toBeInstanceOf(
      StorageSizeError,
    )
    expect(await bucketProvider.read(other)).toBeNull()
  })

  test('a body longer than declared never hands the server all the declared bytes', async () => {
    const other = `mexerica/v1/team/bot/space/${crypto.randomUUID()}`
    const noRemove = Object.assign(new S3BucketProvider(options), { remove: async () => {} })
    const parts = ['abc', 'd']
    const chunks = new ReadableStream<Uint8Array>({
      async pull(controller) {
        const part = parts.shift()

        if (part === undefined) return controller.close()
        if (part === 'd') await Bun.sleep(300)
        controller.enqueue(new TextEncoder().encode(part))
      },
    })

    await expect(noRemove.write(other, chunks, 3)).rejects.toBeInstanceOf(StorageSizeError)
    expect(await bucketProvider.read(other)).toBeNull()
  })

  test('in a versioned bucket every version of the key goes, and only of that key', async () => {
    const admin = new S3Client({
      region: 'us-east-1',
      endpoint,
      forcePathStyle: true,
      credentials: { accessKeyId, secretAccessKey },
    })
    const versioned = `${bucket}-v`
    const provider = new S3BucketProvider({ ...options, bucket: versioned })
    const mine = `mexerica/v1/team/bot/space/${crypto.randomUUID()}`
    const neighbour = `${mine}x`
    const left = async (Prefix: string) => {
      const page = await admin.send(new ListObjectVersionsCommand({ Bucket: versioned, Prefix }))

      return [...(page.Versions ?? []), ...(page.DeleteMarkers ?? [])].map((entry) => entry.Key)
    }

    await admin.send(new CreateBucketCommand({ Bucket: versioned }))
    await admin.send(
      new PutBucketVersioningCommand({
        Bucket: versioned,
        VersioningConfiguration: { Status: 'Enabled' },
      }),
    )
    await provider.write(mine, stream('um'), 2)
    await provider.write(mine, stream('dois'), 4)
    await provider.write(neighbour, stream('vizinho'), 7)
    await provider.remove(mine)
    expect(await left(mine)).toEqual([neighbour])
    expect(await provider.read(mine)).toBeNull()
  })

  test('where versions cannot be listed, a person’s bucket and R2 take a seen-gone delete, another operator bucket does not', async () => {
    const mine = `mexerica/v1/team/bot/space/${crypto.randomUUID()}`
    const noVersions = (kind: 's3' | 'managed', at = endpoint) => {
      const client = new S3Client({
        region: 'us-east-1',
        endpoint,
        forcePathStyle: true,
        credentials: { accessKeyId, secretAccessKey },
      })
      const send = client.send.bind(client) as (command: unknown) => Promise<unknown>

      Object.assign(client, {
        send: (command: unknown) =>
          command instanceof ListObjectVersionsCommand
            ? Promise.reject(
                new S3ServiceException({
                  name: 'NotImplemented',
                  $fault: 'server',
                  $metadata: { httpStatusCode: 501 },
                }),
              )
            : send(command),
      })

      return new S3BucketProvider({ ...options, kind, endpoint: at }, client)
    }

    await bucketProvider.write(mine, stream('fica'), 4)
    await expect(noVersions('managed').remove(mine)).rejects.toThrow('cannot list object versions')
    expect(await bucketProvider.read(mine)).not.toBeNull()
    for (const remover of [
      noVersions('s3'),
      noVersions('managed', 'https://conta.r2.cloudflarestorage.com'),
    ]) {
      await bucketProvider.write(mine, stream('fica'), 4)
      await remover.remove(mine)
      expect(await bucketProvider.read(mine)).toBeNull()
    }
  })

  test('a person’s bucket its owner deleted holds nothing of ours, the operator’s still holds the record', async () => {
    const gone = { ...options, bucket: `mexerica-gone-${crypto.randomUUID().slice(0, 8)}` }

    await new S3BucketProvider(gone).remove(key)
    await expect(new S3BucketProvider({ ...gone, kind: 'managed' }).remove(key)).rejects.toThrow()
  })

  test('refuses any key that is not made of ids', async () => {
    for (const bad of ['../x', 'mexerica/v1/a/b/c/../d', 'other/file'])
      await expect(bucketProvider.write(bad, stream('x'), 1)).rejects.toThrow('invalid storage key')
  })

  test('a server the operator listed is still refused when it is a private address', () => {
    expect(() =>
      connectionTarget(
        { s3: true, s3Endpoints: [endpoint!], encryptionKeyId: 'v1' },
        { service: 's3', endpoint: endpoint! },
      ),
    ).toThrow('does not allow')
  })

  test('without the operator listing it, a name that resolves to a private address is refused', async () => {
    const local = new URL(endpoint!)

    local.hostname = 'localhost.'
    const guarded = new S3BucketProvider({ ...options, endpoint: local.origin, lookup: undefined })

    await expect(guarded.read(key)).rejects.toThrow('not allowed')
    local.hostname = 'localhost'
    const listed = new S3BucketProvider({ ...options, endpoint: local.origin })

    expect(await listed.read(key)).toBeNull()
  })
})
