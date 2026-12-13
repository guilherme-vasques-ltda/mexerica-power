// The signed channel between the panel's Worker and the private entry. Every request carries an
// HMAC-SHA256 over everything that gives it authority, so a request cannot be replayed, altered or
// moved to another route, and the entry checks it before it reads a body or touches the database.
import { createHash, createHmac, timingSafeEqual } from 'node:crypto'

export const CHANNEL_HEADERS = {
  timestamp: 'x-gestao-timestamp',
  nonce: 'x-gestao-nonce',
  bodyHash: 'x-gestao-body-sha256',
  session: 'x-gestao-session',
  clientIp: 'x-gestao-client-ip',
  signature: 'x-gestao-signature',
} as const

/** How far the Worker's clock may be from ours, either way. */
export const CHANNEL_WINDOW_MS = 60_000
const NONCE = /^[A-Za-z0-9_-]{22,64}$/
const SIGNATURE = /^[0-9a-f]{64}$/
const HASH = /^[0-9a-f]{64}$/

export const EMPTY_BODY_HASH = createHash('sha256').update('').digest('hex')

export type ChannelRequest = {
  method: string
  /** Path and query exactly as received, e.g. `/v1/me`. */
  target: string
  header: (name: string) => string | undefined
}

export type ChannelResult =
  | { ok: true; bodyHash: string; session: string | undefined; clientIp: string | undefined }
  | { ok: false; reason: 'unsigned' | 'stale' | 'replayed' | 'bad-signature' }

/** The exact text both sides sign. A field that is absent signs as empty. */
export function channelText(fields: {
  method: string
  target: string
  timestamp: string
  nonce: string
  bodyHash: string
  session?: string
  clientIp?: string
}): string {
  return [
    'gestao-v1',
    fields.method.toUpperCase(),
    fields.target,
    fields.timestamp,
    fields.nonce,
    fields.bodyHash,
    fields.session ?? '',
    fields.clientIp ?? '',
  ].join('\n')
}

export const signChannel = (key: Buffer, text: string) =>
  createHmac('sha256', key).update(text).digest('hex')

/** Nonces seen inside the window, so one signed request is accepted once. Bounded in size. */
export class NonceMemory {
  private seen = new Map<string, number>()

  constructor(private readonly max = 50_000) {}

  /** False when the nonce was already used, or when the memory is full of live nonces. */
  take(nonce: string, now: number): boolean {
    for (const [value, until] of this.seen) {
      if (until > now) break
      this.seen.delete(value)
    }
    if (this.seen.has(nonce) || this.seen.size >= this.max) return false
    this.seen.set(nonce, now + 2 * CHANNEL_WINDOW_MS)

    return true
  }
}

export function verifyChannel(
  request: ChannelRequest,
  keys: Buffer[],
  nonces: NonceMemory,
  now = Date.now(),
): ChannelResult {
  const get = (name: string) => request.header(name) ?? undefined
  const timestamp = get(CHANNEL_HEADERS.timestamp) ?? ''
  const nonce = get(CHANNEL_HEADERS.nonce) ?? ''
  const bodyHash = get(CHANNEL_HEADERS.bodyHash) ?? ''
  const signature = get(CHANNEL_HEADERS.signature) ?? ''

  if (
    !keys.length ||
    !/^\d{13}$/.test(timestamp) ||
    !NONCE.test(nonce) ||
    !HASH.test(bodyHash) ||
    !SIGNATURE.test(signature)
  )
    return { ok: false, reason: 'unsigned' }
  if (Math.abs(now - Number(timestamp)) > CHANNEL_WINDOW_MS) return { ok: false, reason: 'stale' }
  const session = get(CHANNEL_HEADERS.session)
  const clientIp = get(CHANNEL_HEADERS.clientIp)
  const text = channelText({
    method: request.method,
    target: request.target,
    timestamp,
    nonce,
    bodyHash,
    session,
    clientIp,
  })
  const given = Buffer.from(signature, 'hex')
  let matched = false

  // Every key is tried, so the time does not tell which one matched.
  for (const key of keys)
    matched = timingSafeEqual(Buffer.from(signChannel(key, text), 'hex'), given) || matched
  if (!matched) return { ok: false, reason: 'bad-signature' }
  if (!nonces.take(nonce, now)) return { ok: false, reason: 'replayed' }

  return { ok: true, bodyHash, session, clientIp }
}

/** After the body is read: it must be the one the signature covered. */
export const bodyMatches = (body: Uint8Array, signedHash: string) =>
  createHash('sha256').update(body).digest('hex') === signedHash
