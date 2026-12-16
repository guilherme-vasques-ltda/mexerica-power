// Webhook authentication for Recall.ai: HMAC (global 'ours' account) and per-bot tokens (BYOK 'own').
import { createHash, createHmac, randomBytes, timingSafeEqual } from 'node:crypto'

import { findMeetingBotByBotId } from './bot-store'

const MAX_SKEW_SECONDS = 5 * 60

/** Recall signs `id.timestamp.body` with the workspace secret (Standard Webhooks). */
export function verifyRecallSignature(
  secret: string,
  headers: { id?: string; timestamp?: string; signature?: string },
  body: string,
  now = Date.now(),
): boolean {
  const { id, timestamp, signature } = headers

  if (!id || !timestamp || !signature || !secret.startsWith('whsec_')) return false
  const skew = Math.abs(now / 1000 - Number(timestamp))

  if (!Number.isFinite(skew) || skew > MAX_SKEW_SECONDS) return false
  const expected = createHmac('sha256', Buffer.from(secret.slice('whsec_'.length), 'base64'))
    .update(`${id}.${timestamp}.${body}`)
    .digest()

  return signature.split(' ').some((versioned) => {
    const [version, value] = versioned.split(',')
    const given = Buffer.from(value ?? '', 'base64')

    return version === 'v1' && given.length === expected.length && timingSafeEqual(given, expected)
  })
}

/** Generates a 32-byte random per-bot webhook token and its SHA-256 hex digest (MEP-831). */
export function generateBotWebhookToken(): { token: string; tokenHash: string } {
  const token = randomBytes(32).toString('base64url')
  const tokenHash = createHash('sha256').update(token).digest('hex')

  return { token, tokenHash }
}

/** Constant-time verification of a BYOK per-bot webhook token against its stored SHA-256 hash. */
export function verifyBotWebhookToken(token: string, expectedHash: string): boolean {
  if (!token || !expectedHash) return false
  const actual = Buffer.from(createHash('sha256').update(token).digest('hex'), 'utf8')
  const expected = Buffer.from(expectedHash, 'utf8')

  return actual.length === expected.length && timingSafeEqual(actual, expected)
}

/**
 * Verifies a BYOK webhook delivery by matching `(botId, bindingId, botToken)` against the stored
 * `mexerica_meeting_bots` record so a forged webhook from one binding can never reach another workspace's bot.
 */
export async function verifyByokRecallWebhook(input: {
  botId?: string
  bindingId?: string
  botToken?: string
}): Promise<boolean> {
  if (!input.botId || !input.bindingId || !input.botToken) return false
  const record = await findMeetingBotByBotId(input.botId)

  if (!record || record.accountKind !== 'own') return false
  if (record.bindingId !== input.bindingId || !record.webhookTokenHash) return false

  return verifyBotWebhookToken(input.botToken, record.webhookTokenHash)
}

/** Deterministic fallback delivery id when a BYOK realtime endpoint omits `webhook-id`. */
export function fallbackDeliveryId(botId: string, body: string): string {
  const digest = createHash('sha256').update(`${botId}:${body}`).digest('hex').slice(0, 32)

  return `byok-${digest}`
}
