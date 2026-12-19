import { expect, test } from 'bun:test'

import { connectionTarget } from './connection-target'
import { publicConnection } from './connections'
import { BotStorageError } from './files'

import type { StorageConnection } from './types'

const settings = {
  s3: true,
  s3Endpoints: [
    'https://minio.internal:9000',
    'http://minio.internal:9002',
    'http://10.0.0.5:9000',
    'http://localhost:9000',
  ],
  encryptionKeyId: 'v1',
}
const R2 = 'https://0123456789abcdef0123456789abcdef.r2.cloudflarestorage.com'

function refused(input: Parameters<typeof connectionTarget>[1]) {
  try {
    connectionTarget(settings, input)
  } catch (error) {
    return error instanceof BotStorageError ? error.code : 'other'
  }

  return null
}

test('each known service may only call its own host, over https', () => {
  expect(connectionTarget(settings, { service: 'r2', endpoint: R2 })).toEqual({
    endpoint: R2,
    region: 'auto',
  })
  expect(
    connectionTarget(settings, {
      service: 'b2',
      endpoint: 'https://s3.us-west-004.backblazeb2.com',
    }),
  ).toEqual({ endpoint: 'https://s3.us-west-004.backblazeb2.com', region: 'us-west-004' })
  expect(
    connectionTarget(settings, {
      service: 'mamute',
      endpoint: 'https://s3-us-east-1.mamutecloud.com',
    }),
  ).toEqual({ endpoint: 'https://s3-us-east-1.mamutecloud.com', region: 'us-east-1' })
  expect(connectionTarget(settings, { service: 'aws', region: 'sa-east-1' })).toEqual({
    region: 'sa-east-1',
  })
  expect(
    connectionTarget(settings, {
      service: 'bunny',
      endpoint: 'https://de-s3.storage.bunnycdn.com',
    }),
  ).toEqual({ endpoint: 'https://de-s3.storage.bunnycdn.com', region: 'de' })
  expect(
    connectionTarget(settings, {
      service: 'bunny',
      endpoint: 'https://syd-s3.storage.bunnycdn.com',
    }),
  ).toEqual({ endpoint: 'https://syd-s3.storage.bunnycdn.com', region: 'syd' })

  for (const bad of [
    { service: 'r2', endpoint: R2.replace('https', 'http') },
    { service: 'r2', endpoint: `${R2}:8443` },
    { service: 'r2', endpoint: `${R2}/bucket` },
    {
      service: 'r2',
      endpoint: 'https://user:pass@0123456789abcdef0123456789abcdef.r2.cloudflarestorage.com',
    },
    { service: 'r2', endpoint: 'https://r2.cloudflarestorage.com.evil.test' },
    { service: 'r2', endpoint: 'https://169.254.169.254' },
    { service: 'r2' },
    { service: 'b2', endpoint: 'https://127.0.0.1' },
    { service: 'bunny', endpoint: 'https://storage.bunnycdn.com.evil.test' },
    { service: 'bunny', endpoint: 'https://de-s3.storage.bunnycdn.com.evil.test' },
    // The plain storage hosts speak only Bunny's own API, never S3.
    { service: 'bunny', endpoint: 'https://storage.bunnycdn.com' },
    { service: 'bunny', endpoint: 'https://ny.storage.bunnycdn.com' },
    { service: 'bunny', endpoint: 'http://de-s3.storage.bunnycdn.com' },
    { service: 'mamute', endpoint: 'https://s3-us-east-1.mamutecloud.com.evil.test' },
    { service: 'mamute', endpoint: 'http://s3-us-east-1.mamutecloud.com' },
    { service: 'mamute', endpoint: 'https://api.mamutecloud.com' },
    { service: 'mamute', endpoint: 'https://s3-us-east-1.mamutecloud.com:8443' },
    { service: 'mamute', endpoint: 'https://127.0.0.1' },
    { service: 'mamute' },
    { service: 'aws', region: 'sa-east-1', endpoint: 'https://s3.amazonaws.com' },
    { service: 'aws', region: '../x' },
  ] as const)
    expect(refused(bad)).toBe('storage_connection_invalid')
  expect(
    refused({
      service: 'storj',
      endpoint: 'https://gateway.storjshare.io',
    } as unknown as Parameters<typeof connectionTarget>[1]),
  ).toBe('storage_connection_invalid')
})

test('another S3 server only when the operator listed it, over https, never on a private address', () => {
  expect(
    connectionTarget(settings, { service: 's3', endpoint: 'https://minio.internal:9000/' }),
  ).toEqual({ endpoint: 'https://minio.internal:9000', region: 'us-east-1' })
  expect(refused({ service: 's3', endpoint: 'http://minio.internal:9002' })).toBe(
    'storage_connection_invalid',
  )
  expect(refused({ service: 's3', endpoint: 'https://minio.internal:9001' })).toBe(
    'storage_connection_invalid',
  )
  expect(refused({ service: 's3', endpoint: 'https://s3.example.test' })).toBe(
    'storage_connection_invalid',
  )
  expect(refused({ service: 's3', endpoint: 'http://10.0.0.5:9000' })).toBe(
    'storage_connection_invalid',
  )
  expect(refused({ service: 's3', endpoint: 'http://localhost:9000' })).toBe(
    'storage_connection_invalid',
  )
})

test('an app sees the bucket, never a key', () => {
  const at = new Date()
  const shown = publicConnection({
    _id: 'c1',
    teamId: 't',
    userId: 'u',
    service: 'r2',
    bucket: 'meus-arquivos',
    region: 'auto',
    endpoint: R2,
    accessKeyIdTail: 'WXYZ',
    secret: { v: 1, alg: 'A256GCM', keyId: 'v1', iv: 'i', authTag: 'a', ciphertext: 'c' },
    state: 'ok',
    createdAt: at,
    updatedAt: at,
  } satisfies StorageConnection)

  expect(JSON.stringify(shown)).not.toContain('ciphertext')
  expect(Object.keys(shown)).not.toContain('secret')
})
