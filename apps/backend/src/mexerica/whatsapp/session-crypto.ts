import { createCipheriv, createDecipheriv, randomBytes } from 'node:crypto'

import { sha256Hex } from '@/mexerica/sha256-hex'

type SealKey = { id: string; key: Buffer }

/** Same shape as the server's other sealed secrets (`SealedValue`). */
export type SealedValue = {
  v: 1
  alg: 'A256GCM'
  keyId: string
  iv: string
  authTag: string
  ciphertext: string
}

/** The key that seals new values and, during a rotation, the one that still opens old ones. */
export type SessionSealKeys = { current: SealKey; previous?: SealKey }

export class SessionKeyError extends Error {}

function decodeKey(raw: string, name: string, prefix: string): SealKey {
  const key = /^[a-f0-9]{64}$/i.test(raw) ? Buffer.from(raw, 'hex') : Buffer.from(raw, 'base64')

  if (key.length !== 32) throw new SessionKeyError(`${name} must decode to 32 bytes`)

  return { id: `${prefix}-${sha256Hex(key).slice(0, 12)}`, key }
}

/** The keys from their variables; other sealed secrets pass their own variable name and id prefix. */
export function sessionSealKeys(
  current?: string,
  previous?: string,
  name = 'MEXERICA_WHATSAPP_SESSION_KEY',
  prefix = 'wa',
): SessionSealKeys {
  if (!current) throw new SessionKeyError(`${name} is not set`)

  return {
    current: decodeKey(current, name, prefix),
    ...(previous ? { previous: decodeKey(previous, `${name}_PREVIOUS`, prefix) } : {}),
  }
}

/**
 * Seals one session value. The additional data ties the value to its account and key name, so a
 * sealed value moved to another number or slot does not open.
 */
export function sealSessionValue(
  keys: SessionSealKeys,
  context: string,
  plaintext: string,
): SealedValue {
  const iv = randomBytes(12)
  const cipher = createCipheriv('aes-256-gcm', keys.current.key, iv)

  cipher.setAAD(Buffer.from(context, 'utf8'))
  const ciphertext = Buffer.concat([cipher.update(plaintext, 'utf8'), cipher.final()])

  return {
    v: 1,
    alg: 'A256GCM',
    keyId: keys.current.id,
    iv: iv.toString('base64'),
    authTag: cipher.getAuthTag().toString('base64'),
    ciphertext: ciphertext.toString('base64'),
  }
}

/** Opens a sealed value; `stale` says it was sealed with the previous key and should be re-sealed. */
export function openSessionValue(
  keys: SessionSealKeys,
  context: string,
  envelope: SealedValue,
): { plaintext: string; stale: boolean } {
  if (envelope.v !== 1 || envelope.alg !== 'A256GCM') {
    throw new SessionKeyError('unsupported session envelope')
  }
  const match = [keys.current, keys.previous].find((entry) => entry?.id === envelope.keyId)

  if (!match) throw new SessionKeyError('session sealed with an unknown key')
  try {
    const decipher = createDecipheriv('aes-256-gcm', match.key, Buffer.from(envelope.iv, 'base64'))

    decipher.setAAD(Buffer.from(context, 'utf8'))
    decipher.setAuthTag(Buffer.from(envelope.authTag, 'base64'))
    const plaintext = Buffer.concat([
      decipher.update(Buffer.from(envelope.ciphertext, 'base64')),
      decipher.final(),
    ]).toString('utf8')

    return { plaintext, stale: match !== keys.current }
  } catch {
    throw new SessionKeyError('session value does not open with its key')
  }
}
