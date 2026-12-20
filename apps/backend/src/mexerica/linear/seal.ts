import { createCipheriv, createDecipheriv, randomBytes } from 'node:crypto'

import { config } from '@/config'
import { decodeMasterKey } from '@/lib/byos/secrets/shared'
import { AppError } from '@/lib/errors'

/** An AES-256-GCM envelope bound to the Linear key record and field it was sealed for. */
export type LinearSecret = {
  v: 1
  alg: 'A256GCM'
  keyId: string
  iv: string
  authTag: string
  ciphertext: string
}

type Settings = { encryptionKey?: string; encryptionKeyId: string }

const unavailable = () =>
  new AppError(503, 'linear_unavailable', 'Linear is not configured on this server')

const reconnect = () =>
  new AppError(409, 'linear_reconnect', 'Connect this Linear account again to keep using it')

function keys(settings: Settings = config.byos.linear) {
  if (!settings.encryptionKey) throw unavailable()
  try {
    return {
      keyId: settings.encryptionKeyId,
      current: decodeMasterKey(settings.encryptionKey, 'LINEAR_TOKEN_ENCRYPTION_KEY'),
    }
  } catch {
    throw unavailable()
  }
}

/** Whether Linear keys can be stored and read on this server. */
export function sealAvailable(settings: Settings = config.byos.linear): boolean {
  try {
    keys(settings)

    return true
  } catch {
    return false
  }
}

const aad = (context: string) => Buffer.from(`mexerica-linear:v1:${context}`, 'utf8')

/** Seals `plaintext` for `context`: the envelope opens only for the same record and field. */
export function sealKey(plaintext: string, context: string): LinearSecret {
  const { keyId, current } = keys()
  const iv = randomBytes(12)
  const cipher = createCipheriv('aes-256-gcm', current, iv)

  cipher.setAAD(aad(context))
  const ciphertext = Buffer.concat([cipher.update(plaintext, 'utf8'), cipher.final()])

  return {
    v: 1,
    alg: 'A256GCM',
    keyId,
    iv: iv.toString('base64'),
    authTag: cipher.getAuthTag().toString('base64'),
    ciphertext: ciphertext.toString('base64'),
  }
}

function openWith(key: Buffer, envelope: LinearSecret, context: string): string | null {
  try {
    const decipher = createDecipheriv('aes-256-gcm', key, Buffer.from(envelope.iv, 'base64'))

    decipher.setAAD(aad(context))
    decipher.setAuthTag(Buffer.from(envelope.authTag, 'base64'))

    return Buffer.concat([
      decipher.update(Buffer.from(envelope.ciphertext, 'base64')),
      decipher.final(),
    ]).toString('utf8')
  } catch {
    return null
  }
}

/** Opens an envelope sealed for `context`; a wrong record or key asks to connect again. */
export function openKey(envelope: LinearSecret, context: string): string {
  if (envelope.v !== 1 || envelope.alg !== 'A256GCM') throw reconnect()
  const { current } = keys()
  const plaintext = openWith(current, envelope, context)

  if (plaintext === null) throw reconnect()

  return plaintext
}
