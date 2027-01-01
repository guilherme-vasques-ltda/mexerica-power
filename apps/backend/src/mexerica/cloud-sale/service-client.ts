// The private billing service, which alone holds the payment provider's keys. Every answer says it
// is a test and is checked field by field before anything here believes it.

import { z } from 'zod'

import { STOCK_OFFER } from '../cloud-stock/store'

import type { CloudSaleServiceConfig } from '@/config/mexerica-cloud-sale'
import type { RegionalOffer } from '../cloud-commerce/offer'

const TIMEOUT_MS = 30_000
const BUSY_RETRY_MS = 1_000
const BUSY_ATTEMPTS = 3

const date = z
  .number()
  .int()
  .positive()
  .transform((value) => new Date(value))
const minor = z.number().int().nonnegative()
const id = z.string().min(1).max(300)
const hash = z.string().regex(/^[0-9a-f]{64}$/)
const currency = z.string().regex(/^[a-z]{3}$/)
const country = z.string().regex(/^[A-Z]{2}$/)
const audience = z.enum(['personal', 'business'])

const quote = z.object({
  offerId: id,
  version: z.number().int().positive(),
  billingCountry: country,
  currency,
  amountMinor: z.number().int().positive(),
  units: z.number().int().min(1).max(20).optional(),
  audience: audience.optional(),
  people: z.number().int().positive().optional(),
  interval: z.enum(['month', 'year']),
  planId: id,
  priceId: id,
})
const price = { currency, priceId: id, amountMinor: z.number().int().positive() }
const prices = {
  planId: id,
  local: z.object({ country, ...price }),
  international: z.object({ countries: z.array(country), ...price }),
  localMinorPerInternationalUnit: z.number().int().positive(),
}
/** In test mode only an offer marked as a test is ever for sale. */
const offer: z.ZodType<RegionalOffer> = z.object({
  offerId: z.literal(STOCK_OFFER.id),
  version: z.number().int().positive(),
  units: z.number().int().min(1).max(20),
  audience,
  people: z.number().int().positive(),
  maxPeople: z.number().int().positive().optional(),
  simulated: z.literal(true),
  ...prices,
  yearly: z.object(prices).optional(),
})
const market = z.object({ billingCountry: country.nullable(), lockedCurrency: currency.nullable() })
const session = z.object({
  checkoutId: id,
  url: z.url({ protocol: /^https$/ }),
  stripeCustomerId: id,
  openedAt: date,
  expiresAt: date,
  resumeKey: z.string().optional(),
})
const period = { subscriptionId: id, periodStart: date, periodEnd: date }
const cycle = z.object({ ...period, invoiceId: id })
const checkout = session.extend({
  state: z.enum(['open', 'complete', 'expired']),
  payment: z.enum(['none', 'pending', 'paid', 'unknown']),
  cycle: cycle.nullable(),
  stripe: cycle
    .extend({
      orderId: id,
      customerId: id,
      quote,
      amountPaidMinor: minor,
      paidAt: date.nullable(),
      settlement: z.enum(['paid', 'pending', 'failed', 'refunded', 'disputed', 'review']),
      subscriptionActive: z.boolean(),
      cancelAt: date.optional(),
    })
    .nullable(),
  autumn: z
    .object({
      ...period,
      customerId: id,
      planId: id,
      version: z.number().int().positive(),
      granted: z.boolean(),
      cancelAt: date.optional(),
    })
    .nullable(),
})
const payment = z.object({
  id: hash,
  purchaseId: id,
  refundedMinor: minor.optional(),
  date,
  description: z.string().max(200),
  amountMinor: minor,
  currency,
  methodKind: z.string().max(60),
  lastFour: z
    .string()
    .regex(/^\d{4}$/)
    .optional(),
  status: z.enum(['paid', 'failed', 'pending', 'refund_pending', 'refunded', 'disputed']),
})
const payments = z.object({ payments: z.array(payment), nextCursor: z.string().nullable() })
const action = z.object({
  status: z.enum(['applied', 'pending', 'refused']),
  effectiveAt: date.optional(),
  amountMinor: minor.optional(),
})

const OPERATIONS = {
  offer: offer.nullable(),
  offers: z.array(offer),
  market,
  preview: z.object({ quote, market, expiryEnforced: z.boolean() }),
  attach: session,
  close: z.object({}),
  find: z.union([z.literal('absent'), checkout]),
  payments,
  payment: payment.nullable(),
  allPayments: payments,
  creditBalance: z.object({
    monthly: z.object({ granted: z.number(), remaining: z.number() }).nullable(),
    purchased: z.number(),
  }),
  refund: z.enum(['pending', 'refunded']),
  failedRefunds: z.array(
    z.object({ id: hash, paymentId: hash, amountMinor: z.number().int().positive(), currency }),
  ),
  previewPlanChange: z.object({
    quote,
    amountMinor: minor,
    effectiveAt: date,
    direction: z.enum(['up', 'down', 'same']),
  }),
  changePlan: action,
  cancel: action,
  undoCancel: action,
  suspend: action,
  resume: action,
  refundPayment: action,
  grantCredits: action,
}

type Operations = typeof OPERATIONS
export type ServiceCall = <Name extends keyof Operations>(
  operation: Name,
  input: Record<string, unknown>,
  signal?: AbortSignal,
) => Promise<z.output<Operations[Name]>>

/** `code` is the service's own word for a refusal, or `unavailable`. */
export class ServiceError extends Error {
  constructor(
    readonly operation: string,
    readonly code: string,
  ) {
    super(`The billing service did not answer ${operation}: ${code}`)
  }
}

const envelope = z.object({ environment: z.literal('test'), result: z.unknown() })
const errorBody = z.object({ error: z.object({ code: z.string().regex(/^[a-z_]{1,60}$/) }) })

export function createServiceCall(
  { url, token }: Pick<CloudSaleServiceConfig, 'url' | 'token'>,
  request: (url: string, init: RequestInit) => Promise<Response> = fetch,
): ServiceCall {
  async function once(operation: string, body: string, signal: AbortSignal) {
    const response = await request(`${url}/cloud-sale/${operation}`, {
      method: 'POST',
      redirect: 'error',
      headers: { 'Content-Type': 'application/json', Authorization: `Bearer ${token}` },
      body,
      signal,
    }).catch(() => null)

    if (!response) throw new ServiceError(operation, 'unavailable')
    const answer: unknown = await response.json().catch(() => null)

    if (response.ok) return answer
    const refused = errorBody.safeParse(answer)

    throw new ServiceError(operation, refused.success ? refused.data.error.code : 'unavailable')
  }

  return async (operation, input, signal) => {
    const body = JSON.stringify(input)
    const timeout = AbortSignal.timeout(TIMEOUT_MS)
    const limit = signal ? AbortSignal.any([signal, timeout]) : timeout

    for (let attempt = 1; ; attempt++) {
      try {
        const answer = envelope.safeParse(await once(operation, body, limit))
        const result = answer.success && OPERATIONS[operation].safeParse(answer.data.result)

        if (!result || !result.success) throw new ServiceError(operation, 'unexpected_answer')

        return result.data as never
      } catch (error) {
        // Another change of this purchase is under way: it ends in a moment.
        if (!(error instanceof ServiceError) || error.code !== 'busy' || attempt === BUSY_ATTEMPTS)
          throw error
        await new Promise((resolve) => setTimeout(resolve, BUSY_RETRY_MS))
      }
    }
  }
}
