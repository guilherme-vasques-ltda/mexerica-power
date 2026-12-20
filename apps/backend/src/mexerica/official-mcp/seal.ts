import { createCipheriv, createDecipheriv, randomBytes } from 'node:crypto'

import { config } from '@/config'
import { decodeMasterKey } from '@/lib/byos/secrets/shared'
import { AppError } from '@/lib/errors'

/** An AES-256-GCM envelope bound to the record and field it was sealed for. */
export type OfficialMcpSecret = {
  v: 1
  alg: 'A256GCM'
  keyId: string
  iv: string
  authTag: string
  ciphertext: string
}

type Keys = { keyId: string; current: Buffer; previous?: Buffer }

function keys(settings = config.mexericaOfficialMcp): Keys {
  if (!settings.encryptionKey) {
    throw new AppError(503, 'credential_key_unavailable', 'Official MCP sign-in is not configured')
  }
  try {
    return {
      keyId: settings.encryptionKeyId,
      current: decodeMasterKey(settings.encryptionKey, 'MEXERICA_OFFICIAL_MCP_ENCRYPTION_KEY'),
      previous: settings.encryptionKeyPrevious
        ? decodeMasterKey(
            settings.encryptionKeyPrevious,
            'MEXERICA_OFFICIAL_MCP_ENCRYPTION_KEY_PREVIOUS',
          )
        : undefined,
    }
  } catch {
    throw new AppError(503, 'credential_key_unavailable', 'Official MCP sign-in is not configured')
  }
}

/** Whether tokens can be stored on this server. */
export function sealAvailable(settings = config.mexericaOfficialMcp): boolean {
  try {
    keys(settings)

    return true
  } catch {
    return false
  }
}

const aad = (context: string) => Buffer.from(`mexerica-official-mcp:v1:${context}`, 'utf8')

/** Seals `plaintext` for `context` (record and field): an envelope opens only for the same one. */
export function sealOfficial(plaintext: string, context: string): OfficialMcpSecret {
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

function openWith(key: Buffer, envelope: OfficialMcpSecret, context: string): string | null {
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

/** Opens an envelope sealed for `context`, with the current key or the one it replaced. */
export function openOfficial(envelope: OfficialMcpSecret, context: string): string {
  if (envelope.v !== 1 || envelope.alg !== 'A256GCM') {
    throw new AppError(409, 'official_mcp_reconnect', 'Sign in again to keep using this connection')
  }
  const { keyId, current, previous } = keys()
  const order = previous && envelope.keyId !== keyId ? [previous, current] : [current, previous]

  for (const key of order) {
    const plaintext = key ? openWith(key, envelope, context) : null

    if (plaintext !== null) return plaintext
  }
  throw new AppError(409, 'official_mcp_reconnect', 'Sign in again to keep using this connection')
}
