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

const PRECHECKS: Record<AuthScheme, (c: Context, secret: string, mode: WebhookAuthMode) => void> = {
  secret: (c, secret) => {
    const provided = c.req.header('X-Webhook-Secret') ?? c.req.query('secret') ?? ''

    if (!provided || !timingSafeStringEqual(provided, secret)) throw invalidSecret()
  },
  bearer: (c, secret) => {
    const token = extractBearerToken(c.req.header('Authorization'))

    if (!token || !timingSafeStringEqual(token, secret)) throw invalidSecret()
  },
  gitlab: (c, secret) => {
    const token = c.req.header('X-Gitlab-Token') ?? ''

    if (!token || !timingSafeStringEqual(token, secret)) throw invalidSignature()
  },
  github: (c) => {
    if (!c.req.header('X-Hub-Signature-256')?.trim()) throw invalidSignature()
  },
  stripe: (c) => {
    if (!c.req.header('Stripe-Signature')?.trim()) throw invalidSignature()
  },
  linear: (c) => {
    if (!c.req.header('Linear-Signature')?.trim()) throw invalidSignature()
  },
  sentry: (c) => {
    if (!c.req.header('Sentry-Hook-Signature')?.trim()) throw invalidSignature()
  },
  'standard-webhooks': (c) => {
    if (!c.req.header('webhook-signature')?.trim() || !c.req.header('webhook-id')?.trim()) {
      throw invalidSignature()
    }
    if (!c.req.header('webhook-timestamp')?.trim()) throw staleWebhook()
  },
  hmac: (c, _secret, mode) => {
    if (!genericHmacHeader(c, mode)?.trim()) throw invalidSignature()
  },
}

export function precheckWebhookAuth(
  c: Context,
  scheme: AuthScheme,
  secret: string,
  mode: WebhookAuthMode,
): void {
  PRECHECKS[scheme](c, secret, mode)
}

function verifyTimestampedV1Header(
  header: string,
  secret: string,
  rawBody: Uint8Array,
  nowMs: number,
): void {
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
  const timestamp = requireHeaderTimestamp(timestampRaw, nowMs)
  const signed = Buffer.concat([Buffer.from(`${timestamp}.`, 'utf8'), rawBody])
  const expected = hmacSha256Raw(secret, signed)
  const matched = v1Values.some((val) => {
    const got = decodeStrictHex32(val)

    return got !== null && timingSafeBytesEqual(got, expected)
  })

  if (!matched) throw invalidSignature()
}

function verifyStandardWebhooks(
  c: Context,
  secret: string,
  rawBody: Uint8Array,
  nowMs: number,
): void {
  const id = c.req.header('webhook-id')?.trim() ?? ''
  const signatureHeader = c.req.header('webhook-signature')?.trim() ?? ''
  const timestamp = requireHeaderTimestamp(c.req.header('webhook-timestamp'), nowMs)

  if (!id || !signatureHeader) throw invalidSignature()

  const parts = signatureHeader.split(/\s+/)

  if (parts.length > MAX_SIGNATURE_CANDIDATES) throw invalidSignature()

  const candidates = parts.flatMap((part) => {
    if (!part.startsWith('v1,')) return []
    const decoded = decodeStrictBase6432(part.slice(3))

    return decoded ? [decoded] : []
  })

  if (candidates.length === 0) throw invalidSignature()

  const keys: Buffer[] = [Buffer.from(secret, 'utf8')]

  if (secret.startsWith('whsec_') && secret.length > 6) {
    const decodedKey = Buffer.from(secret.slice(6), 'base64')

    if (decodedKey.length > 0) keys.push(decodedKey)
  }
  const signed = Buffer.concat([Buffer.from(`${id}.${timestamp}.`, 'utf8'), rawBody])
  const expected = keys.map((key) => hmacSha256Raw(key, signed))
  const matched = candidates.some((got) => expected.some((want) => timingSafeBytesEqual(got, want)))

  if (!matched) throw invalidSignature()
}

function verifyRawHexDigest(
  header: string | undefined,
  secret: string,
  rawBody: Uint8Array,
  requireSha256Prefix: boolean,
): void {
  const trimmed = header?.trim() ?? ''
  let got: Buffer | null

  if (requireSha256Prefix) {
    got = trimmed.startsWith('sha256=') ? decodeStrictHex32(trimmed.slice(7)) : null
  } else {
    got = decodeHexOrPrefixedSha256(trimmed)
  }

  if (!got) throw invalidSignature()
  if (!timingSafeBytesEqual(got, hmacSha256Raw(secret, rawBody))) throw invalidSignature()
}

function verifyGenericHmac(
  c: Context,
  secret: string,
  rawBody: Uint8Array,
  mode: WebhookAuthMode,
  nowMs: number,
): void {
  const header = genericHmacHeader(c, mode)?.trim() ?? ''

  if (header.includes(',') && /(?:^|,)\s*t=/.test(header)) {
    verifyTimestampedV1Header(header, secret, rawBody, nowMs)

    return
  }

  const tsHeader = c.req.header('X-Webhook-Timestamp') ?? c.req.header('X-Timestamp')

  if (tsHeader !== undefined) requireHeaderTimestamp(tsHeader, nowMs)

  const got = header.startsWith('sha256=')
    ? decodeStrictHex32(header.slice(7))
    : (decodeStrictHex32(header) ?? decodeStrictBase6432(header))

  if (!got) throw invalidSignature()
  if (!timingSafeBytesEqual(got, hmacSha256Raw(secret, rawBody))) throw invalidSignature()
}

export function verifyWebhookSignatureBytes(
  c: Context,
  scheme: AuthScheme,
  secret: string,
  rawBody: Uint8Array,
  opts: { mode: WebhookAuthMode; nowMs: number },
): void {
  switch (scheme) {
    case 'secret':
    case 'bearer':
    case 'gitlab':
      return
    case 'github':
      verifyRawHexDigest(c.req.header('X-Hub-Signature-256'), secret, rawBody, true)

      return
    case 'stripe':
      verifyTimestampedV1Header(c.req.header('Stripe-Signature') ?? '', secret, rawBody, opts.nowMs)

      return
    case 'linear':
      verifyRawHexDigest(c.req.header('Linear-Signature'), secret, rawBody, false)

      return
    case 'sentry': {
      const tsHeader = c.req.header('Sentry-Hook-Timestamp')

      if (tsHeader !== undefined) requireHeaderTimestamp(tsHeader, opts.nowMs)
      verifyRawHexDigest(c.req.header('Sentry-Hook-Signature'), secret, rawBody, false)

      return
    }
    case 'standard-webhooks':
      verifyStandardWebhooks(c, secret, rawBody, opts.nowMs)

      return
    case 'hmac':
      verifyGenericHmac(c, secret, rawBody, opts.mode, opts.nowMs)
  }
}
