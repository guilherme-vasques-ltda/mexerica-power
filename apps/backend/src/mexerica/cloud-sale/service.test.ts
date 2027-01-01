import { expect, test } from 'bun:test'

import { STOCK_OFFER } from '../cloud-stock/store'

import { createServiceCall, ServiceError } from './service-client'
import { createServicePorts } from './service-ports'
import { createServiceOfferContext, createServiceSale } from './service-sale'

import type { AttachIntent } from '../cloud-checkout/ports'
import type { StockOrder } from '../cloud-stock/store'

const at = Date.parse('2027-01-10T12:00:00Z')
const token = 't'.repeat(40)
const url = 'https://billing.example.test'
const price = (currency: string, amountMinor: number, interval = 'month') => ({
  currency,
  amountMinor,
  priceId: `price_${currency}_${interval}`,
})
const terms = (interval: string) => ({
  planId: `plan_${interval}`,
  local: { country: 'BR', ...price('brl', 3, interval) },
  international: { countries: ['US'], ...price('usd', 2, interval) },
  localMinorPerInternationalUnit: 200,
})
const offer = {
  offerId: STOCK_OFFER.id,
  version: 1,
  units: 1,
  audience: 'personal',
  people: 1,
  simulated: true,
  ...terms('month'),
  yearly: terms('year'),
}
const order = {
  _id: 'order-1',
  teamId: 'team-1',
  generation: 2,
  createdAt: new Date(at),
  quote: { billingCountry: 'BR', currency: 'brl', audience: 'personal', people: 1 },
} as unknown as StockOrder
const intent: AttachIntent = {
  idempotencyKey: 'key',
  attach: {
    customerId: 'team-1',
    planId: 'plan_month',
    currency: 'brl',
    redirectMode: 'always',
    checkoutSessionParams: {
      clientReferenceId: 'order-1',
      subscriptionData: { metadata: { orderId: 'order-1' } },
    },
  },
}

/** A service that answers each operation from `answers`; a function may change its mind. */
function service(answers: Record<string, unknown>) {
  const asked: { operation: string; input: Record<string, unknown>; init: RequestInit }[] = []
  const call = createServiceCall({ url, token }, async (address, init) => {
    const operation = address.replace(`${url}/cloud-sale/`, '')
    const input = JSON.parse(init.body as string) as Record<string, unknown>

    asked.push({ operation, input, init })
    const answer = answers[operation]
    const result: unknown = typeof answer === 'function' ? answer(input) : answer

    return result instanceof Response ? result : Response.json({ environment: 'test', result })
  })

  return { asked, call, ports: createServicePorts(call, { eventSecret: 's'.repeat(40) }) }
}
const refusal = (code: string, status = 409) => Response.json({ error: { code } }, { status })
const failure = (promise: Promise<unknown>) =>
  promise.then(
    () => null,
    (error: unknown) => error as Error & { code?: string },
  )

test('sends the service key and believes only a complete answer of the test environment', async () => {
  const { asked, call } = service({ offers: [offer] })

  expect(await call('offers', {})).toMatchObject([{ simulated: true }])
  expect(new Headers(asked[0]!.init.headers).get('authorization')).toBe(`Bearer ${token}`)
  for (const answer of [
    Response.json({ environment: 'live', result: [offer] }),
    Response.json({ environment: 'test', result: [{ ...offer, simulated: false }] }),
    Response.json({ environment: 'test', result: [{ ...offer, offerId: 'another' }] }),
    new Response('down', { status: 502 }),
  ])
    expect(await failure(service({ offers: () => answer }).call('offers', {}))).toBeInstanceOf(
      Error,
    )
})

test('waits a moment when another change of the purchase is under way', async () => {
  let times = 0
  const { ports } = service({
    suspend: () => (++times === 1 ? refusal('busy') : { status: 'applied', effectiveAt: at }),
  })

  expect(await ports.suspend!('order-1', 'key')).toEqual({
    status: 'applied',
    effectiveAt: new Date(at),
  })
  expect(times).toBe(2)
})

test('an offer needs a country: of the last payment first, else of the request', async () => {
  let known: string | null = null
  const { asked, call } = service({
    offer,
    market: () => ({ billingCountry: known, lockedCurrency: null }),
  })
  const context = createServiceOfferContext(call)
  const selection = { audience: 'personal', people: 1, attemptKey: 'not for the service' } as const

  expect(await context('team-1', selection)).toBeNull()
  expect(await context('team-1', selection, 'US')).toMatchObject({
    market: { billingCountry: 'US' },
  })
  known = 'BR'
  expect(await context('team-1', selection, 'US')).toMatchObject({
    market: { billingCountry: 'BR' },
  })
  expect(asked.find(({ operation }) => operation === 'offer')!.input).toEqual({
    audience: 'personal',
    people: 1,
  })
})

test('without an answer nothing is offered, and the reason stays here', async () => {
  const error = await failure(
    Promise.resolve(createServiceOfferContext(service({}).call)('team-1', undefined, 'BR')),
  )

  expect(error).toMatchObject({ code: 'sale_unavailable' })
  expect(JSON.stringify(error)).not.toContain('billing')
  await expect(service({ offer: null }).ports.offer(order)).rejects.toThrow('offer_unavailable')
})

test('the preview carries the purchase the server asked about', async () => {
  const quote = {
    offerId: offer.offerId,
    version: 1,
    billingCountry: 'BR',
    interval: 'month',
    planId: 'plan_month',
    ...price('brl', 3),
  }
  const { asked, ports } = service({
    preview: {
      quote,
      market: { billingCountry: 'BR', lockedCurrency: null },
      expiryEnforced: true,
    },
  })

  expect(await ports.preview(order)).toMatchObject({
    orderId: 'order-1',
    teamId: 'team-1',
    generation: 2,
    quote,
  })
  expect(asked[0]!.input).toMatchObject({ orderId: 'order-1', reservedAt: at })
})

test('a page that did not open in time is closed, and a refused one is explained', async () => {
  const session = {
    checkoutId: 'cs_1',
    url: 'https://checkout.example.test/1',
    stripeCustomerId: 'cus_1',
    openedAt: at,
    expiresAt: at + 1000,
  }
  const late = service({ attach: session, close: {} })
  const controller = new AbortController()

  controller.abort()
  expect(await failure(late.ports.attach(intent, { signal: controller.signal }))).not.toBeNull()
  const [opening, closing] = late.asked

  expect(closing).toMatchObject({
    operation: 'close',
    input: { orderId: 'order-1', openingId: opening!.input.openingId },
  })
  for (const [code, shown] of [
    ['already_paid', 'payment_confirming'],
    ['too_late', 'resume_closed'],
    ['offer_changed', 'offer_unavailable'],
  ] as const) {
    const refused = service({ attach: () => refusal(code) })

    expect(await failure(refused.ports.attach(intent))).toMatchObject({ code: shown, status: 409 })
    expect(refused.asked).toHaveLength(1)
  }
})

test('a refund the bank refused is final, and any other failure is tried again', async () => {
  const refund = (code: string, status?: number) =>
    service({ refund: refusal(code, status) }).ports.refund('order-1', 'key', 'invoice-1')

  expect(await refund('refund_failed')).toBe('refused')
  expect(await failure(refund('provider_unavailable', 503))).toBeInstanceOf(ServiceError)
})

test('management hears the words it knows', async () => {
  const unknown = service({ allPayments: () => refusal('invalid_cursor', 400) })

  await expect(unknown.ports.allPayments!({ group: undefined, cursor: 'x' })).rejects.toThrow(
    'Invalid billing cursor',
  )
  const selection = { audience: 'personal', people: 1, interval: 'year' } as const
  const refused = service({ offer, previewPlanChange: () => refusal('offer_unavailable') })

  await expect(refused.ports.previewPlanChange!(order, selection, new Date(at))).rejects.toThrow(
    'offer_unavailable',
  )
  expect(refused.asked[1]!.input).toMatchObject({
    orderId: 'order-1',
    quote: { planId: 'plan_year', currency: 'brl', interval: 'year' },
  })
})

test('a balance that does not come is not waited for', async () => {
  const call = createServiceCall(
    { url, token },
    (_, { signal }) =>
      new Promise((_resolve, reject) => {
        signal!.addEventListener('abort', () => reject(new Error('aborted')))
      }),
  )
  const ports = createServicePorts(call, { eventSecret: 's'.repeat(40), creditBalanceMs: 5 })

  expect(await failure(ports.creditBalance!('team-1'))).toMatchObject({ code: 'unavailable' })
})

test('the reminders must fit the time files are kept', () => {
  const times = { graceMs: 1, keepMs: 10, remindBeforeMs: [10] }

  expect(() => createServiceSale({ url, token, eventSecret: 's'.repeat(40), ...times })).toThrow(
    'Cloud retention reminders',
  )
})
