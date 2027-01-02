// A real bucket, end to end (MEP-1270): the same path a person's connection takes, against the
// service named in the environment. Skipped unless MEXERICA_LIVE_BUCKET_SERVICE is set, so CI never
// calls out; run by hand with a throwaway bucket and keys:
//   MEXERICA_LIVE_BUCKET_SERVICE=bunny MEXERICA_LIVE_BUCKET=zona \
//   MEXERICA_LIVE_BUCKET_ENDPOINT=https://de-s3.storage.bunnycdn.com \
//   MEXERICA_LIVE_BUCKET_KEY_ID=... MEXERICA_LIVE_BUCKET_SECRET=... \
//   bun test src/mexerica/bot-storage/bucket-live.test.ts
import { randomBytes, randomUUID } from 'node:crypto'

import { describe, expect, test } from 'bun:test'

import { sha256Hex } from '@/mexerica/sha256-hex'

import { testBucket } from './bucket-test'
import { connectionBody, connectionTarget } from './connection-target'
import { BotStorageError } from './files'
import { S3BucketProvider } from './providers/s3'

const env = (name: string) => process.env[`MEXERICA_LIVE_BUCKET${name}`]?.trim() || undefined
const service = env('_SERVICE')
const input = connectionBody.parse({
  service: service ?? 'r2',
  bucket: env('') ?? 'unset',
  region: env('_REGION'),
  endpoint: env('_ENDPOINT'),
  accessKeyId: env('_KEY_ID') ?? 'unset-key',
  secretAccessKey: env('_SECRET') ?? 'unset-secret',
})
const settings = { s3: true, s3Endpoints: [], encryptionKeyId: 'v1' }

function open(overrides: Partial<typeof input> = {}) {
  const chosen = { ...input, ...overrides }

  return new S3BucketProvider({
    kind: 's3',
    bucket: chosen.bucket,
    ...connectionTarget(settings, chosen),
    accessKeyId: chosen.accessKeyId,
    secretAccessKey: chosen.secretAccessKey,
  })
}

async function code(run: () => Promise<unknown>) {
  try {
    await run()
  } catch (error) {
    return error instanceof BotStorageError ? error.code : 'other'
  }

  return null
}

describe.skipIf(!service)(`a real ${service ?? ''} bucket`, () => {
  test('passes the connection test the server runs before saving', async () => {
    await testBucket(open())
  }, 60_000)

  test('keeps a 5 MB file byte for byte and deletes it', async () => {
    const provider = open()
    const key = `mexerica/v1/probe/live/check/${randomUUID()}`
    const bytes = randomBytes(5 * 1024 * 1024)
    const sum = (data: Buffer) => sha256Hex(data)

    try {
      await provider.write(key, new Blob([bytes]).stream(), bytes.byteLength)
      const stored = await provider.read(key)
      const back = Buffer.from(await new Response(stored?.body).arrayBuffer())

      expect(sum(back)).toBe(sum(bytes))
    } finally {
      await provider.remove(key)
    }
    expect(await provider.read(key)).toBeNull()
  }, 180_000)

  test('a wrong secret and a missing bucket each answer their own code', async () => {
    expect(
      await code(() => testBucket(open({ secretAccessKey: `${input.secretAccessKey}x` }))),
    ).toBe('storage_keys_refused')
    expect(
      await code(() => testBucket(open({ bucket: `mexerica-none-${randomUUID().slice(0, 8)}` }))),
    ).toMatch(/^storage_(bucket_not_found|keys_no_access|keys_refused)$/u)
  }, 60_000)
})
