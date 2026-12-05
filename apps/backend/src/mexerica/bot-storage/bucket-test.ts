import { randomUUID } from 'node:crypto'

import { S3ServiceException } from '@aws-sdk/client-s3'

import { BotStorageError } from './files'

import type { BotStorageProvider } from './provider'

function refusal(error: unknown): string {
  const name = error instanceof S3ServiceException ? error.name : ''

  if (name === 'NoSuchBucket') return 'This bucket does not exist'
  if (['InvalidAccessKeyId', 'SignatureDoesNotMatch', 'InvalidToken'].includes(name))
    return 'These keys were not accepted'
  if (name === 'AccessDenied' || name === 'Forbidden')
    return 'These keys cannot write, read and delete in this bucket'
  if (name) return 'The bucket refused the test'

  return 'Could not reach this address'
}

/** At most `limit` bytes of a body, as text; the rest is never read. */
async function head(body: ReadableStream<Uint8Array>, limit: number): Promise<string> {
  const reader = body.getReader()
  const chunks: Uint8Array[] = []
  let size = 0

  try {
    while (size < limit) {
      const { done, value } = await reader.read()

      if (done) break
      chunks.push(value.subarray(0, limit - size))
      size += value.byteLength
    }
  } finally {
    await reader.cancel().catch(() => {})
  }

  return Buffer.concat(chunks).toString('utf8')
}

/** Writes, reads back and deletes a small object, as the server will do with real files. */
export async function testBucket(provider: BotStorageProvider): Promise<void> {
  const key = `mexerica/v1/probe/connection/check/${randomUUID()}`
  const text = 'mexerica storage check'

  try {
    await provider.write(key, new Blob([text]).stream(), Buffer.byteLength(text))
    const stored = await provider.read(key)
    const back = stored && (await head(stored.body, Buffer.byteLength(text) + 1))

    await provider.remove(key)
    if (back !== text) throw new Error('mismatch')
    if (await provider.read(key)) throw new Error('not removed')
  } catch (error) {
    await provider.remove(key).catch(() => {})
    if (error instanceof Error && ['mismatch', 'not removed'].includes(error.message))
      throw new BotStorageError(
        400,
        'storage_connection_failed',
        'The bucket did not keep the test file as sent',
      )
    throw new BotStorageError(400, 'storage_connection_failed', refusal(error))
  }
}
