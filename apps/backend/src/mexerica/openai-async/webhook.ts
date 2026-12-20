import { z } from 'zod'

import { AppError } from '@/lib/errors'
import { hmacSha256Raw, timingSafeBytesEqual } from '@/mexerica/webhook-inbound/crypto'
import { parseProviderChallenge } from '@/mexerica/webhook-inbound/providers'
import { parseWebhookPayload, readRawWebhookBody } from '@/mexerica/webhook-inbound/raw-body'
import {
  claimWebhookDelivery,
  releaseWebhookDelivery,
} from '@/mexerica/webhook-inbound/replay-store'

import { remoteId } from './contract'
import { wake } from './store'

import type { Context } from 'hono'

const channel = 'openai-async-v1'
const eventShape = z.object({
  type: z.enum([
    'response.completed',
    'response.failed',
    'response.incomplete',
    'response.cancelled',
  ]),
  data: z.object({ id: remoteId.refine((id) => id.startsWith('resp_')) }),
})

export const webhookDeps = {
  claim: (deliveryId: string) =>
    claimWebhookDelivery({ triggerId: channel, deliveryId, source: 'standard-webhooks' }),
  release: (deliveryId: string) => releaseWebhookDelivery(channel, deliveryId),
  wake,
  now: Date.now,
}

export async function receiveWebhook(c: Context, key: string, deps = webhookDeps) {
  const challenge = parseProviderChallenge(
    c,
    'standard-webhooks',
    '',
    'standard-webhooks',
    deps.now(),
  )
  const raw = await readRawWebhookBody(c, 16 * 1024)
  const invalid = () =>
    new AppError(401, 'invalid_signature', 'Webhook signature missing or invalid')

  if (challenge.kind !== 'standard-webhooks' || challenge.id.length > 200) throw invalid()
  const signed = Buffer.concat([Buffer.from(`${challenge.id}.${challenge.timestamp}.`), raw])
  const expected = hmacSha256Raw(Buffer.from(key.slice(6), 'base64'), signed)

  if (!challenge.digests.some((digest) => timingSafeBytesEqual(digest, expected))) throw invalid()
  const event = eventShape.safeParse(parseWebhookPayload(raw, 'application/json'))

  if (!event.success || (await deps.claim(challenge.id)) === 'duplicate') return c.body(null, 204)
  try {
    await deps.wake(event.data.data.id)
  } catch (error) {
    await deps.release(challenge.id)
    throw error
  }

  return c.body(null, 204)
}
