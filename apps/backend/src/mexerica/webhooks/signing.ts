import { createHmac, randomBytes, timingSafeEqual } from 'node:crypto'

import { decryptWebhookSecret, encryptWebhookSecret, sealers } from '@/lib/byos/secrets'
import { AppError } from '@/lib/errors'

import type { EncryptedSecret } from '@/lib/byos/secrets'

export const WEBHOOK_SIGNATURE_HEADER = 'X-Mexerica-Signature-256'
export const WEBHOOK_DELIVERY_HEADER = 'X-Mexerica-Delivery'
export const WEBHOOK_EVENT_HEADER = 'X-Mexerica-Event'
export const WEBHOOK_SECRET_PREFIX = 'whsec_'
export const DEFAULT_SIGNATURE_TOLERANCE_SECONDS = 300
export const DEFAULT_ROTATION_GRACE_HOURS = 24
export const MAX_ROTATION_GRACE_HOURS = 168

export type PreviousSigningSecret = {
  value: EncryptedSecret
  expiresAt: Date
}

/** Generates a 192-bit signing secret prefixed for secret-scanner recognition. */
export function generateWebhookSigningSecret(): string {
  return `${WEBHOOK_SECRET_PREFIX}${randomBytes(24).toString('hex')}`
}

/** Computes the hex HMAC-SHA256 digest over `<unix_seconds>.<body>`. */
export function signWebhookPayload(secret: string, timestampSeconds: number, body: string): string {
  return createHmac('sha256', secret)
    .update(`${String(timestampSeconds)}.${body}`, 'utf8')
    .digest('hex')
}

/**
 * Formats `X-Mexerica-Signature-256: t=<sec>,v1=<hex>[,v1=<prev_hex>]` for an
 * outbound webhook delivery. Returns null for legacy endpoints without a secret.
 */
export function buildSignatureHeader(params: {
  body: string
  now?: Date
  signingSecret?: EncryptedSecret
  previousSigningSecret?: PreviousSigningSecret
}): string | null {
  if (!params.signingSecret) return null
  const now = params.now ?? new Date()
  const timestamp = Math.floor(now.getTime() / 1000)
  const primary = signWebhookPayload(
    decryptWebhookSecret(params.signingSecret),
    timestamp,
    params.body,
  )
  const parts = [`t=${String(timestamp)}`, `v1=${primary}`]

  if (
    params.previousSigningSecret &&
    params.previousSigningSecret.expiresAt.getTime() > now.getTime()
  ) {
    const previous = signWebhookPayload(
      decryptWebhookSecret(params.previousSigningSecret.value),
      timestamp,
      params.body,
    )

    if (previous !== primary) parts.push(`v1=${previous}`)
  }

  return parts.join(',')
}

/** Applies Mexerica delivery, event, and HMAC signature headers onto `headers`. */
export function applyMexericaDeliveryHeaders(params: {
  headers: Headers
  id: string
  body: string
  at: Date
  eventType?: string
  signingSecret?: EncryptedSecret
  previousSigningSecret?: PreviousSigningSecret
}): void {
  params.headers.set(WEBHOOK_DELIVERY_HEADER, params.id)
  if (params.eventType) params.headers.set(WEBHOOK_EVENT_HEADER, params.eventType)
  const signature = buildSignatureHeader({
    body: params.body,
    now: params.at,
    signingSecret: params.signingSecret,
    previousSigningSecret: params.previousSigningSecret,
  })

  if (signature) params.headers.set(WEBHOOK_SIGNATURE_HEADER, signature)
}

/** Verifies `X-Mexerica-Signature-256` against `secret` in constant time within the tolerance window. */
export function verifyWebhookSignature(params: {
  header: string | null | undefined
  body: string
  secret: string
  nowSeconds?: number
  toleranceSeconds?: number
}): boolean {
  if (!params.header) return false
  let timestampToken: string | undefined
  const signatures: string[] = []

  for (const part of params.header.split(',')) {
    const trimmed = part.trim()

    if (!trimmed) continue
    const eq = trimmed.indexOf('=')

    if (eq <= 0) return false
    const key = trimmed.slice(0, eq)
    const value = trimmed.slice(eq + 1)

    if (key === 't') {
      if (timestampToken !== undefined) return false
      timestampToken = value
    } else if (key === 'v1') {
      signatures.push(value)
    }
  }
  if (!timestampToken || !/^\d+$/.test(timestampToken) || signatures.length === 0) return false
  const timestamp = Number.parseInt(timestampToken, 10)
  const nowSeconds = params.nowSeconds ?? Math.floor(Date.now() / 1000)
  const tolerance = params.toleranceSeconds ?? DEFAULT_SIGNATURE_TOLERANCE_SECONDS

  if (!Number.isSafeInteger(timestamp) || Math.abs(nowSeconds - timestamp) > tolerance) return false
  const expected = Buffer.from(signWebhookPayload(params.secret, timestamp, params.body), 'hex')

  return signatures.some((candidate) => {
    if (!/^[0-9a-f]{64}$/i.test(candidate)) return false
    const actual = Buffer.from(candidate.toLowerCase(), 'hex')

    return actual.length === expected.length && timingSafeEqual(actual, expected)
  })
}

/** Generates and seals a new signing secret when the webhook encryption key is configured. */
export function sealNewWebhookSigningSecret(): {
  secret: string
  encrypted: EncryptedSecret
} | null {
  if (!sealers.webhooks.available()) return null
  const secret = generateWebhookSigningSecret()

  return { secret, encrypted: encryptWebhookSecret(secret) }
}

/** Ensures the webhook encryption key is configured, throwing 503 credential_key_unavailable otherwise. */
export function requireWebhookSealingKey(): void {
  if (!sealers.webhooks.available()) {
    throw new AppError(
      503,
      'credential_key_unavailable',
      'MEXERICA_WEBHOOK_ENCRYPTION_KEY or LINODE_BYOK_ENCRYPTION_KEY or CLOUDFLARE_BYOK_ENCRYPTION_KEY is required to store webhook signing secrets.',
    )
  }
}

/**
 * Parses numeric `Retry-After` seconds into milliseconds clamped to `[0, maxMs]`.
 * Returns null when the header is missing or not an integer delay.
 */
export function parseRetryAfterMs(headerValue: string | null, maxMs: number): number | null {
  if (!headerValue) return null
  const trimmed = headerValue.trim()

  if (!/^\d+$/.test(trimmed)) return null
  const seconds = Number.parseInt(trimmed, 10)

  if (!Number.isFinite(seconds)) return null

  return Math.min(Math.max(seconds * 1000, 0), maxMs)
}
