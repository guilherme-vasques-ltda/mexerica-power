import { createHmac, timingSafeEqual } from 'node:crypto'

import { z } from 'zod'

import type { SaleEvent } from '../cloud-checkout/ports'

const TOLERANCE_MS = 5 * 60_000
const HEADER = /^t=(\d{1,12}),v1=([0-9a-f]{64})$/
const eventSchema = z.strictObject({
  id: z.string().min(1).max(200),
  environment: z.literal('test'),
  orderId: z.string().min(1).max(200),
})

/** `t=<seconds>,v1=<HMAC of "t.body">`, signed by the billing service. */
export function verifyServiceEvent(
  secret: string,
  rawBody: string,
  signature: string,
  now: Date,
): SaleEvent | null {
  const [, seconds, sent] = HEADER.exec(signature) ?? []

  if (!seconds || !sent || Math.abs(now.getTime() - Number(seconds) * 1000) > TOLERANCE_MS)
    return null
  const expected = createHmac('sha256', secret).update(`${seconds}.${rawBody}`).digest()

  if (!timingSafeEqual(Buffer.from(sent, 'hex'), expected)) return null
  try {
    return eventSchema.parse(JSON.parse(rawBody))
  } catch {
    return null
  }
}
