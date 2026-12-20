import { AppError } from '@/lib/errors'

import {
  decodeStrictBase6432,
  decodeStrictHex32,
  hmacSha256Raw,
  isTimestampWithinWindow,
  parseTimestampSeconds,
  timingSafeBytesEqual,
  timingSafeStringEqual,
} from './crypto'

import type { WebhookAuthMode } from './types'
import type { Context } from 'hono'

export type AuthScheme = Exclude<WebhookAuthMode, 'auto'>

export type ProviderChallenge =
  | { kind: 'static' }
  | { kind: 'raw'; digests: Buffer[] }
  | { kind: 'timestamped-v1'; timestamp: string; digests: Buffer[] }
  | { kind: 'standard-webhooks'; id: string; timestamp: string; digests: Buffer[] }

const MAX_SIGNATURE_CANDIDATES = 10
const BEARER_PREFIX = /^Bearer\s+/i

const invalidSecret = () =>
  new AppError(401, 'invalid_secret', 'Webhook secret missing or incorrect')
const invalidSignature = () =>
  new AppError(401, 'invalid_signature', 'Webhook signature missing or invalid')
const staleWebhook = () =>
  new AppError(
    401,
    'stale_webhook',
    'Webhook timestamp is missing, invalid, or outside the allowed window',
  )

function extractBearerToken(header: string | undefined): string {
  if (!header || !BEARER_PREFIX.test(header)) return ''

  return header.slice(6).trim()
}

function requireHeaderTimestamp(raw: string | undefined, nowMs: number): string {
  if (raw === undefined) throw staleWebhook()
  const ts = parseTimestampSeconds(raw)

  if (ts === null || !isTimestampWithinWindow(ts, nowMs)) throw staleWebhook()

  return raw.trim()
}

function decodeHexOrPrefixedSha256(header: string): Buffer | null {
  const raw = header.startsWith('sha256=') ? header.slice(7) : header

  return decodeStrictHex32(raw)
}

function genericHmacHeader(c: Context, mode: WebhookAuthMode): string | undefined {
  return (
    c.req.header('X-Signature-256') ??
    c.req.header('X-Webhook-Signature') ??
    c.req.header('X-Signature') ??
    (mode === 'hmac' ? c.req.header('X-Hub-Signature-256') : undefined)
  )
}

export function resolveAuthScheme(c: Context, mode: WebhookAuthMode): AuthScheme {
  if (mode !== 'auto') return mode

  if (c.req.header('X-Webhook-Secret') !== undefined || c.req.query('secret') !== undefined) {
    return 'secret'
  }
  if (c.req.header('Stripe-Signature') !== undefined) return 'stripe'
  if (c.req.header('webhook-signature') !== undefined) return 'standard-webhooks'
  if (c.req.header('X-Hub-Signature-256') !== undefined) return 'github'
  if (c.req.header('Linear-Signature') !== undefined) return 'linear'
  if (c.req.header('Sentry-Hook-Signature') !== undefined) return 'sentry'
  if (c.req.header('X-Gitlab-Token') !== undefined) return 'gitlab'
  if (genericHmacHeader(c, mode) !== undefined) return 'hmac'
  if (BEARER_PREFIX.test(c.req.header('Authorization') ?? '')) return 'bearer'

  throw invalidSecret()
}

function parseTimestampedV1Challenge(header: string, nowMs: number): ProviderChallenge {
  let timestampRaw: string | undefined
  const v1Values: string[] = []

  for (const part of header.split(',')) {
    const eq = part.indexOf('=')

    if (eq <= 0) continue
    const key = part.slice(0, eq).trim()
    const value = part.slice(eq + 1).trim()

    if (key === 't' && timestampRaw === undefined) timestampRaw = value
    else if (key === 'v1') v1Values.push(value)
  }

  if (v1Values.length === 0 || v1Values.length > MAX_SIGNATURE_CANDIDATES) {
    throw invalidSignature()
  }
  const digests = v1Values.flatMap((val) => {
    const decoded = decodeStrictHex32(val)

    return decoded ? [decoded] : []
  })

  if (digests.length === 0) throw invalidSignature()

  return {
    kind: 'timestamped-v1',
    timestamp: requireHeaderTimestamp(timestampRaw, nowMs),
    digests,
  }
}

function parseStandardWebhooksChallenge(c: Context, nowMs: number): ProviderChallenge {
  const id = c.req.header('webhook-id')?.trim() ?? ''
  const signatureHeader = c.req.header('webhook-signature')?.trim() ?? ''

  if (!id || !signatureHeader) throw invalidSignature()

  const timestamp = requireHeaderTimestamp(c.req.header('webhook-timestamp'), nowMs)
  const parts = signatureHeader.split(/\s+/)

  if (parts.length > MAX_SIGNATURE_CANDIDATES) throw invalidSignature()

  const digests = parts.flatMap((part) => {
    if (!part.startsWith('v1,')) return []
    const decoded = decodeStrictBase6432(part.slice(3))

    return decoded ? [decoded] : []
  })

  if (digests.length === 0) throw invalidSignature()

  return { kind: 'standard-webhooks', id, timestamp, digests }
}

function parseRawHexChallenge(
  header: string | undefined,
  requireSha256Prefix: boolean,
): ProviderChallenge {
  const trimmed = header?.trim() ?? ''
  let decoded: Buffer | null

  if (requireSha256Prefix) {
    decoded = trimmed.startsWith('sha256=') ? decodeStrictHex32(trimmed.slice(7)) : null
  } else {
    decoded = decodeHexOrPrefixedSha256(trimmed)
  }

  if (!decoded) throw invalidSignature()

  return { kind: 'raw', digests: [decoded] }
}

function parseGenericHmacChallenge(
  c: Context,
  mode: WebhookAuthMode,
  nowMs: number,
): ProviderChallenge {
  const header = genericHmacHeader(c, mode)?.trim() ?? ''

  if (!header) throw invalidSignature()
  if (header.includes(',') && /(?:^|,)\s*t=/.test(header)) {
    return parseTimestampedV1Challenge(header, nowMs)
  }

  // Note: X-Webhook-Timestamp / X-Timestamp are unsigned advisory headers when
  // the signature only covers rawBody; replay defense uses body:sha256(rawBody).
  const tsHeader = c.req.header('X-Webhook-Timestamp') ?? c.req.header('X-Timestamp')

  if (tsHeader !== undefined) requireHeaderTimestamp(tsHeader, nowMs)

  const decoded = header.startsWith('sha256=')
    ? decodeStrictHex32(header.slice(7))
    : (decodeStrictHex32(header) ?? decodeStrictBase6432(header))

  if (!decoded) throw invalidSignature()

  return { kind: 'raw', digests: [decoded] }
}

/**
 * Validates static credentials, required headers, digest encodings, and header
 * timestamps BEFORE reading up to 1 MiB of the request body.
 */
export function parseProviderChallenge(
  c: Context,
  scheme: AuthScheme,
  staticSecret: string,
  mode: WebhookAuthMode,
  nowMs: number,
): ProviderChallenge {
  switch (scheme) {
    case 'secret': {
      const provided = c.req.header('X-Webhook-Secret') ?? c.req.query('secret') ?? ''

      if (!provided || !timingSafeStringEqual(provided, staticSecret)) throw invalidSecret()

      return { kind: 'static' }
    }
    case 'bearer': {
      const token = extractBearerToken(c.req.header('Authorization'))

      if (!token || !timingSafeStringEqual(token, staticSecret)) throw invalidSecret()

      return { kind: 'static' }
    }
    case 'gitlab': {
      const token = c.req.header('X-Gitlab-Token') ?? ''

      if (!token || !timingSafeStringEqual(token, staticSecret)) throw invalidSignature()

      return { kind: 'static' }
    }
    case 'github':
      return parseRawHexChallenge(c.req.header('X-Hub-Signature-256'), true)
    case 'stripe':
      return parseTimestampedV1Challenge(c.req.header('Stripe-Signature') ?? '', nowMs)
    case 'linear':
      return parseRawHexChallenge(c.req.header('Linear-Signature'), false)
    case 'sentry': {
      // Sentry signs rawBody only; Sentry-Hook-Timestamp is validated when present,
      // while replay defense relies on the signed body hash.
      const tsHeader = c.req.header('Sentry-Hook-Timestamp')

      if (tsHeader !== undefined) requireHeaderTimestamp(tsHeader, nowMs)

      return parseRawHexChallenge(c.req.header('Sentry-Hook-Signature'), false)
    }
    case 'standard-webhooks':
      return parseStandardWebhooksChallenge(c, nowMs)
    case 'hmac':
      return parseGenericHmacChallenge(c, mode, nowMs)
  }
}

export function verifyProviderChallenge(
  challenge: ProviderChallenge,
  hmacSecret: string,
  rawBody: Uint8Array,
): void {
  if (challenge.kind === 'static') return

  if (challenge.kind === 'raw') {
    const expected = hmacSha256Raw(hmacSecret, rawBody)
    const matched = challenge.digests.some((got) => timingSafeBytesEqual(got, expected))

    if (!matched) throw invalidSignature()

    return
  }

  if (challenge.kind === 'timestamped-v1') {
    const signed = Buffer.concat([Buffer.from(`${challenge.timestamp}.`, 'utf8'), rawBody])
    const expected = hmacSha256Raw(hmacSecret, signed)
    const matched = challenge.digests.some((got) => timingSafeBytesEqual(got, expected))

    if (!matched) throw invalidSignature()

    return
  }

  const keys: Buffer[] = [Buffer.from(hmacSecret, 'utf8')]

  if (hmacSecret.startsWith('whsec_') && hmacSecret.length > 6) {
    const decodedKey = Buffer.from(hmacSecret.slice(6), 'base64')

    if (decodedKey.length > 0) keys.push(decodedKey)
  }
  const signed = Buffer.concat([
    Buffer.from(`${challenge.id}.${challenge.timestamp}.`, 'utf8'),
    rawBody,
  ])
  const expected = keys.map((key) => hmacSha256Raw(key, signed))
  const matched = challenge.digests.some((got) =>
    expected.some((want) => timingSafeBytesEqual(got, want)),
  )

  if (!matched) throw invalidSignature()
}
