import { createHash, createHmac, randomBytes, timingSafeEqual } from 'node:crypto'

export const WEBHOOK_TIMESTAMP_TOLERANCE_SECONDS = 300

const HEX_32_BYTES = /^[0-9a-f]{64}$/i
const BASE64_32_BYTES = /^[A-Za-z0-9+/]{43}=?$/
const UNIX_SECONDS = /^\d{1,12}$/
const UNIX_FLEXIBLE = /^\d{1,15}$/

export function sha256Hex(data: Uint8Array | string): string {
  return createHash('sha256').update(data).digest('hex')
}

export function hmacSha256Raw(key: Uint8Array | string, data: Uint8Array | string): Buffer {
  return createHmac('sha256', key).update(data).digest()
}

export function timingSafeBytesEqual(a: Uint8Array, b: Uint8Array): boolean {
  return a.length === b.length && timingSafeEqual(a, b)
}

/**
 * Compares secrets without leaking length by hashing both inputs under an
 * ephemeral random 256-bit key before running timingSafeEqual on the 32-byte
 * digests.
 */
export function timingSafeStringEqual(provided: string, expected: string): boolean {
  const key = randomBytes(32)
  const a = createHmac('sha256', key).update(provided, 'utf8').digest()
  const b = createHmac('sha256', key).update(expected, 'utf8').digest()

  return timingSafeEqual(a, b)
}

export function decodeStrictHex32(value: string): Buffer | null {
  if (!HEX_32_BYTES.test(value)) return null

  return Buffer.from(value, 'hex')
}

function stripTrailingEquals(value: string): string {
  return value.endsWith('=') ? value.slice(0, -1) : value
}

export function decodeStrictBase6432(value: string): Buffer | null {
  if (!BASE64_32_BYTES.test(value)) return null

  const buf = Buffer.from(value, 'base64')

  if (buf.length !== 32) return null
  if (stripTrailingEquals(buf.toString('base64')) !== stripTrailingEquals(value)) return null

  return buf
}

export function parseTimestampSeconds(raw: string): number | null {
  const trimmed = raw.trim()

  if (!UNIX_SECONDS.test(trimmed)) return null

  const value = Number(trimmed)

  return Number.isSafeInteger(value) ? value : null
}

/** Normalizes Unix seconds or milliseconds (for Linear webhookTimestamp). */
export function parseFlexibleTimestampSeconds(value: unknown): number | null {
  let num: number

  if (typeof value === 'number') {
    num = value
  } else if (typeof value === 'string' && UNIX_FLEXIBLE.test(value.trim())) {
    num = Number(value.trim())
  } else {
    return null
  }

  if (!Number.isFinite(num) || num <= 0) return null

  return num >= 1e12 ? num / 1000 : num
}

export function isTimestampWithinWindow(
  timestampSeconds: number,
  nowMs = Date.now(),
  toleranceSeconds = WEBHOOK_TIMESTAMP_TOLERANCE_SECONDS,
): boolean {
  const nowSeconds = Number.isInteger(timestampSeconds) ? Math.floor(nowMs / 1000) : nowMs / 1000

  return Math.abs(nowSeconds - timestampSeconds) <= toleranceSeconds
}
