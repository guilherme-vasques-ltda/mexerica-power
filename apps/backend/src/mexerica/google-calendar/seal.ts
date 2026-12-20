import { createCipheriv, createDecipheriv, randomBytes } from 'node:crypto'

import { config } from '@/config'
import { decodeMasterKey } from '@/lib/byos/secrets/shared'
import { AppError } from '@/lib/errors'

/** An AES-256-GCM envelope bound to the record and field it was sealed for. */
export type CalendarSecret = {
  v: 1
  alg: 'A256GCM'
  keyId: string
  iv: string
  authTag: string
  ciphertext: string
}

type Settings = Pick<
  typeof config.mexericaGoogleCalendar,
  'encryptionKey' | 'encryptionKeyPrevious' | 'encryptionKeyId'
>

const unavailable = () =>
  new AppError(503, 'google_calendar_unavailable', 'Calendars are not configured on this server')

function keys(settings: Settings = config.mexericaGoogleCalendar) {
  if (!settings.encryptionKey) throw unavailable()
  try {
    return {
      keyId: settings.encryptionKeyId,
      current: decodeMasterKey(settings.encryptionKey, 'MEXERICA_GOOGLE_CALENDAR_ENCRYPTION_KEY'),
      previous: settings.encryptionKeyPrevious
        ? decodeMasterKey(
            settings.encryptionKeyPrevious,
            'MEXERICA_GOOGLE_CALENDAR_ENCRYPTION_KEY_PREVIOUS',
          )
        : undefined,
    }
  } catch {
    throw unavailable()
  }
}

/** Whether tokens and calendar links can be stored on this server. */
export function sealAvailable(settings: Settings = config.mexericaGoogleCalendar): boolean {
  try {
    keys(settings)

    return true
  } catch {
    return false
  }
}

const aad = (context: string) => Buffer.from(`mexerica-calendar:v1:${context}`, 'utf8')

/** Seals `plaintext` for `context`: the envelope opens only for the same record and field. */
export function sealCalendar(plaintext: string, context: string): CalendarSecret {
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

function openWith(key: Buffer, envelope: CalendarSecret, context: string): string | null {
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
export function openCalendar(envelope: CalendarSecret, context: string): string {
  const reconnect = new AppError(
    409,
    'google_calendar_reconnect',
    'Connect this calendar again to keep using it',
  )

  if (envelope.v !== 1 || envelope.alg !== 'A256GCM') throw reconnect
  const { keyId, current, previous } = keys()
  const order = previous && envelope.keyId !== keyId ? [previous, current] : [current, previous]

  for (const key of order) {
    const plaintext = key ? openWith(key, envelope, context) : null

    if (plaintext !== null) return plaintext
  }
  throw reconnect
}
