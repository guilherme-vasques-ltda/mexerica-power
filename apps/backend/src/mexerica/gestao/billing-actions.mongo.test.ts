import { randomBytes, randomUUID } from 'node:crypto'

import { afterAll, beforeAll, describe, expect, test } from 'bun:test'
import { ObjectId } from 'mongodb'

import { config } from '@/config'
import { tunnelBus } from '@/lib/agent/devices/local-runtime/bus'
import { runtimePresenceStore } from '@/lib/agent/devices/local-runtime/presence'
import { holderChannel } from '@/lib/agent/devices/local-runtime/protocol'
import { closeDb, connectDb } from '@/lib/db'
import { teams, users } from '@/lib/identity/shared'

import { bindingOf } from '../cloud-commerce/renewal-state'
import { advancePendingBillingActions } from '../cloud-commerce/billing-action-processing'
import { cloudBillingActions, cloudCheckouts, ensureCheckoutIndexes } from '../cloud-checkout/store'
import { advancePendingCheckouts } from '../cloud-checkout/worker'
import { cloudHistory } from '../cloud-history/store'
import { sameQuote } from '../cloud-stock/commerce'
import { advanceCloudRenewal } from '../cloud-commerce/renewal-events'
import type { RenewalPorts } from '../cloud-commerce/renewal-events'
import { readLinkedSubscription } from '../cloud-commerce/renewal-state'
import { applyRenewalAccess } from '../cloud-binding/renewal-access'
import { stockDenial } from '../cloud-binding/gate'
import { customerSubscription } from '../cloud-customer/status'
import { ensureStockIndexes, stockMachines, stockOrders } from '../cloud-stock/store'
import { gestaoOperators, grantOperator } from './operators'
import { confirmations, takeChange } from './confirmations'
import { OWNER_TOKEN, NOW, setup, signedRequest } from './app-test-support'

import type { BillingActionDeps } from './billing-act'
import type { ProviderActionResult, SalePorts } from '../cloud-checkout/ports'
import type { StockQuote } from '../cloud-stock/commerce'
import type { CheckoutRecord, RenewalRecord } from '../cloud-checkout/store'
import type { CloudSubscription } from '../cloud-commerce/renewal'

const enabled = Boolean(process.env.TEST_MONGODB_URI)
const previousMode = config.mexericaCloudSale.mode
const operatorA = new ObjectId().toHexString()
const operatorB = new ObjectId().toHexString()
const tokenB = randomBytes(32).toString('base64url')
const tag = randomBytes(5).toString('hex')
const teamIds: string[] = []
const operatorIds = [operatorA, operatorB]
const keepMs = 300_000
const periodStart = new Date(NOW.getTime() - 60_000)
const periodEnd = new Date(NOW.getTime() + 30 * 24 * 60 * 60_000)

type ActionKind = 'change_plan' | 'cancel' | 'undo_cancel' | 'suspend' | 'resume'
type FailureMode = 'normal' | 'before' | 'after' | 'pending'

type Fixture = {
  teamId: string
  purchaseId: string
  ownerId: string
  quote: StockQuote
  orders: {
    _id: string
    deviceId: string
    machineId: string
  }[]
}

type ProviderHarness = SalePorts & {
  behavior: FailureMode
  setBehavior: (mode: FailureMode) => void
  calls: { kind: ActionKind; key: string }[]
  effects: Set<string>
  previews: Map<number, StockQuote>
  scheduledQuote?: StockQuote
  currentQuote: StockQuote
}

const quote = (people: number, amountMinor: number, units = 1, version = 1): StockQuote => ({
  offerId: 'fixture-cloud-offer',
  version,
  billingCountry: 'ZZ',
  currency: 'xxx',
  amountMinor,
  audience: 'business',
  people,
  interval: 'month',
  planId: `fixture-plan-${String(people)}-${String(version)}`,
  priceId: `fixture-price-${String(people)}-${String(version)}`,
  units,
})

async function addMachine(teamId: string, providerRef: string, orderId?: string) {
  const id = `machine-${randomUUID()}`

  await stockMachines().insertOne({
    _id: id,
    provider: `fixture-${teamId}`,
    providerRef,
    region: 'eu',
    generation: 1,
    verified: true,
    blocked: false,
    size: { vcpus: 4, memoryGb: 8, diskGb: 80 },
    healthy: true,
    lastSignalAt: NOW,
    ...(orderId ? { orderId } : {}),
    createdAt: NOW,
  })

  return id
}

async function createPurchase(
  options: {
    units?: number
    renewalStatus?: RenewalRecord['status']
    operatorSuspended?: boolean
    paymentSuspended?: boolean
  } = {},
): Promise<Fixture> {
  const teamId = new ObjectId().toHexString()
  const ownerId = new ObjectId().toHexString()
  const purchaseId = `purchase-${randomUUID()}`
  const units = options.units ?? 1
  const baseQuote = quote(3, 90, units)
  const owner = new ObjectId(ownerId)
  const secondMember = new ObjectId()
  const team = {
    _id: new ObjectId(teamId),
    name: `Fixture Billing Team ${tag}`,
    avatarUrl: '',
    contactEmails: [],
    ownerID: owner,
    members: [
      { userId: owner, role: 'ADMINISTRATOR' as const, joinedAt: NOW },
      { userId: secondMember, role: 'VIEWER' as const, joinedAt: NOW },
    ],
    createdAt: NOW,
    updatedAt: NOW,
  }

  await teams().insertOne(team)
  teamIds.push(teamId)
  const orders: Fixture['orders'] = []
  const allocations: CloudSubscription['allocations'] = []

  for (let unit = 1; unit <= units; unit += 1) {
    const orderId = unit === 1 ? purchaseId : `order-${randomUUID()}`
    const machineId = await addMachine(teamId, `${tag}-${randomUUID()}`, orderId)
    const deviceId = `device-${randomUUID()}`
    const order = {
      _id: orderId,
      purchaseId,
      unit,
      teamId,
      userId: ownerId,
      quote: baseQuote,
      attemptKey: `attempt-${randomUUID()}`,
      machineId,
      generation: 1,
      status: 'linked' as const,
      deviceId,
      linkedAt: periodStart,
      createdAt: periodStart,
      expiresAt: periodEnd,
      access: {
        revision: 1,
        ...(options.operatorSuspended ? { operatorSuspendedAt: NOW } : {}),
        ...(options.paymentSuspended ? { suspendedAt: NOW } : {}),
      },
    }

    await stockOrders().insertOne(order)
    orders.push({ _id: orderId, deviceId, machineId })
    allocations.push({
      _id: orderId,
      teamId,
      userId: ownerId,
      machineId,
      generation: 1,
      quote: baseQuote,
      deviceId,
    })
  }
  const cycle = {
    subscriptionId: `subscription-${purchaseId}`,
    invoiceId: `invoice-${purchaseId}`,
    periodStart,
    periodEnd,
  }
  const subscription: CloudSubscription = {
    allocation: allocations[0]!,
    allocations,
    stripeCustomerId: `customer-${purchaseId}`,
    cycle,
    graceUntil: new Date(periodEnd.getTime() + 60_000),
    status: options.renewalStatus ?? 'active',
    review: false,
    ...(options.renewalStatus === 'retained'
      ? { keepUntil: new Date(NOW.getTime() + keepMs) }
      : {}),
  }
  const renewal: RenewalRecord = {
    cycle,
    status: subscription.status,
    graceUntil: subscription.graceUntil,
    review: false,
    allocation: subscription.allocation,
    allocations,
    binding: bindingOf(subscription),
    revision: 1,
    checkedAt: NOW,
    pending: [],
    ...(subscription.keepUntil ? { keepUntil: subscription.keepUntil } : {}),
  }
  const sale = {
    _id: purchaseId,
    teamId,
    attemptKey: `purchase-${purchaseId}`,
    machineId: orders[0]!.machineId,
    generation: 1,
    quote: baseQuote,
    phase: 'linked' as const,
    confirmedAt: periodStart,
    paymentConfirmedAt: periodStart,
    session: {
      checkoutId: `checkout-${purchaseId}`,
      url: 'https://payments.example.test/session',
      stripeCustomerId: subscription.stripeCustomerId,
      openedAt: periodStart,
      expiresAt: periodEnd,
    },
    cycle,
    renewal,
    units: orders.map((order, index) => ({
      orderId: order._id,
      unit: index + 1,
      machineId: order.machineId,
      generation: 1,
    })),
    checkedAt: NOW,
    createdAt: periodStart,
    ...(options.renewalStatus === 'ending'
      ? {
          operatorCancellation: {
            actionId: `old-action-${purchaseId}`,
            priorStatus: 'active' as const,
            when: 'period_end' as const,
          },
        }
      : {}),
  }

  await cloudCheckouts().insertOne(sale)

  return { teamId, purchaseId, ownerId, quote: baseQuote, orders }
}

function providerFor(purchase: Fixture, currentTime = NOW): ProviderHarness {
  const calls: { kind: ActionKind; key: string }[] = []
  const effects = new Set<string>()
  const results = new Map<string, ProviderActionResult>()
  const previews = new Map<number, StockQuote>([[3, purchase.quote]])
  let behavior: FailureMode = 'normal'
  let currentQuote = purchase.quote
  let scheduledQuote: StockQuote | undefined
  const invoke = async (
    kind: ActionKind,
    key: string,
    effectiveAt: Date,
    amountMinor: number,
    effect: () => void,
  ): Promise<ProviderActionResult> => {
    calls.push({ kind, key })
    const cached = results.get(key)

    if (cached) return cached
    const fail = behavior

    if (fail === 'before') {
      behavior = 'normal'
      throw new Error('Provider did not answer')
    }
    if (fail === 'pending') return { status: 'pending' }
    effect()
    effects.add(key)
    const result = { status: 'applied' as const, effectiveAt, amountMinor }

    results.set(key, result)
    if (fail === 'after') {
      behavior = 'normal'
      throw new Error('Provider answer was lost')
    }

    return result
  }
  const provider = {
    environment: 'test' as const,
    verify: { stripe: () => null, autumn: () => null },
    offer: async () => ({}) as never,
    preview: async () => ({}) as never,
    attach: async () => undefined,
    find: async () => 'absent' as const,
    refund: async () => 'pending' as const,
    notifyOperator: async () => undefined,
    previewPlanChange: async (order: { quote: StockQuote }, selection: { people: number }) => {
      const target = previews.get(selection.people) ?? order.quote
      const difference = target.amountMinor - order.quote.amountMinor
      const direction = difference > 0 ? 'up' : difference < 0 ? 'down' : 'same'

      return {
        quote: target,
        amountMinor: direction === 'up' ? 12 : 0,
        effectiveAt: direction === 'down' ? periodEnd : currentTime,
        direction,
      }
    },
    changePlan: async (
      _purchaseId: string,
      next: StockQuote,
      effectiveAt: Date,
      amountMinor: number,
      key: string,
    ) =>
      invoke('change_plan', key, effectiveAt, amountMinor, () => {
        if (effectiveAt > currentTime) scheduledQuote = next
        else {
          currentQuote = next
          scheduledQuote = undefined
        }
      }),
    cancel: async (_purchaseId: string, when: 'period_end' | 'now', key: string) =>
      invoke('cancel', key, when === 'now' ? currentTime : periodEnd, 0, () => undefined),
    undoCancel: async (_purchaseId: string, key: string) =>
      invoke('undo_cancel', key, currentTime, 0, () => undefined),
    suspend: async (_purchaseId: string, key: string) =>
      invoke('suspend', key, currentTime, 0, () => undefined),
    resume: async (_purchaseId: string, key: string) =>
      invoke('resume', key, currentTime, 0, () => undefined),
    setBehavior(mode: FailureMode) {
      behavior = mode
    },
    get behavior() {
      return behavior
    },
    calls,
    effects,
    previews,
    get currentQuote() {
      return currentQuote
    },
    get scheduledQuote() {
      return scheduledQuote
    },
  }

  return provider as ProviderHarness
}

const verified = () =>
  (() =>
    Promise.resolve({
      verified: true,
      authenticationInfo: { userVerified: true, newCounter: 0 },
    })) as never

const verifiedTake: NonNullable<BillingActionDeps['take']> = (asker, answer, expected, at) =>
  takeChange(asker, answer, expected, at, verified())

async function addOperator(userId: string, name: string) {
  await users().insertOne({
    _id: new ObjectId(userId),
    email: `${name}.${tag}@example.test`,
    name,
    username: `${name}-${tag}`,
    avatarURL: '',
    language: 'en',
    mfa: {
      totp: { v: 1, alg: 'A256GCM', keyId: 'fixture', iv: '', authTag: '', ciphertext: '' },
      enabledAt: NOW,
      lastStep: 0,
      recoveryCodes: [],
      passkeys: [
        { id: 'key-fixture', publicKey: 'AA', counter: 0, name: 'fixture', createdAt: NOW },
      ],
    },
    createdAt: NOW,
    updatedAt: NOW,
  })
  await grantOperator({
    userId,
    role: 'owner',
    grantedBy: 'fixture',
    expiresAt: new Date(NOW.getTime() + 60 * 60_000),
    now: NOW,
  })
}

async function setUpOperators() {
  await addOperator(operatorA, 'operator-a')
  await addOperator(operatorB, 'operator-b')
}

function makeApp(provider: ProviderHarness, tokenForB = tokenB) {
  return setup({
    sessions: {
      [OWNER_TOKEN]: { id: 'session-owner-a', userId: operatorA, passkeyAt: NOW },
      [tokenForB]: { id: 'session-owner-b', userId: operatorB, passkeyAt: NOW },
    },
    grants: {
      [operatorA]: { id: 'operator-a', userId: operatorA, role: 'owner' },
      [operatorB]: { id: 'operator-b', userId: operatorB, role: 'owner' },
    },
    data: {
      billing: {
        enabled: () => true,
        ports: () => provider,
        keepMs: () => keepMs,
        take: verifiedTake,
      },
    },
  }).app
}

async function confirmExpandedPurchase(
  fixture: Fixture,
  provider: ProviderHarness,
  expandedQuote: StockQuote,
) {
  const sale = await cloudCheckouts().findOne({ _id: fixture.purchaseId })
  const cycle = sale!.renewal!.cycle
  const session = sale!.session!

  provider.find = async () => ({
    ...session,
    state: 'complete',
    payment: 'paid',
    cycle,
    stripe: {
      ...cycle,
      orderId: fixture.purchaseId,
      customerId: session.stripeCustomerId,
      quote: expandedQuote,
      amountPaidMinor: expandedQuote.amountMinor,
      paidAt: NOW,
      settlement: 'paid',
      subscriptionActive: true,
    },
    autumn: {
      ...cycle,
      customerId: fixture.teamId,
      planId: expandedQuote.planId,
      version: expandedQuote.version,
      granted: true,
    },
  })
}

async function post(
  app: ReturnType<typeof makeApp>,
  path: string,
  body: Record<string, unknown>,
  session = OWNER_TOKEN,
) {
  return app.fetch(signedRequest(path, { method: 'POST', session, body: JSON.stringify(body) }))
}

function actionBody(fixture: Fixture, action: ActionKind, attemptKey = `attempt-${randomUUID()}`) {
  const body: Record<string, unknown> = {
    teamId: fixture.teamId,
    purchaseId: fixture.purchaseId,
    action,
    attemptKey,
    teamName: `Fixture Billing Team ${tag}`,
    reason: 'Owner requested this subscription change',
  }

  if (action === 'change_plan')
    Object.assign(body, { audience: 'business', people: 4, interval: 'month' })
  if (action === 'cancel') body.when = 'period_end'

  return body
}

async function previewAction(
  app: ReturnType<typeof makeApp>,
  body: Record<string, unknown>,
  session = OWNER_TOKEN,
) {
  const response = await post(app, '/v1/billing/preview', body, session)

  return { response, body: (await response.json()) as Record<string, unknown> }
}

function actBody(body: Record<string, unknown>, preview: Record<string, unknown>) {
  const confirmation = preview.confirmation as { ticket: string }

  return {
    ...body,
    fingerprint: preview.fingerprint,
    expiresAt: preview.expiresAt,
    ticket: confirmation.ticket,
    response: { id: 'key-fixture' },
  }
}

const actionCases: {
  action: ActionKind
  renewalStatus?: RenewalRecord['status']
  operatorSuspended?: boolean
  cancelWhen?: 'period_end' | 'now'
}[] = [
  { action: 'change_plan' },
  { action: 'cancel', cancelWhen: 'period_end' },
  { action: 'cancel', cancelWhen: 'now' },
  { action: 'undo_cancel', renewalStatus: 'ending' },
  { action: 'suspend' },
  { action: 'resume', operatorSuspended: true },
]

function makeCaseBody(
  fixture: Fixture,
  action: ActionKind,
  options: { cancelWhen?: 'period_end' | 'now'; people?: number } = {},
) {
  const body = actionBody(fixture, action)

  if (action === 'cancel') body.when = options.cancelWhen ?? 'period_end'
  if (action === 'change_plan') body.people = options.people ?? 4

  return body
}

async function finishPreview(
  app: ReturnType<typeof makeApp>,
  body: Record<string, unknown>,
  session = OWNER_TOKEN,
) {
  const { response, body: preview } = await previewAction(app, body, session)

  expect(response.status).toBe(200)
  expect(typeof preview.fingerprint).toBe('string')
  expect(typeof preview.expiresAt).toBe('string')
  expect(typeof (preview.confirmation as { ticket?: unknown })?.ticket).toBe('string')

  return { preview, confirmed: actBody(body, preview) }
}

async function removeFixtures() {
  const database = await connectDb()

  for (const teamId of teamIds) {
    await Promise.all([
      teams().deleteOne({ _id: new ObjectId(teamId) }),
      cloudCheckouts().deleteMany({ teamId }),
      cloudBillingActions().deleteMany({ teamId }),
      cloudHistory().deleteMany({ teamId }),
      stockOrders().deleteMany({ teamId }),
      stockMachines().deleteMany({ provider: `fixture-${teamId}` }),
      database.collection('agent_devices').deleteMany({ 'box.teamId': teamId }),
    ])
  }
  await Promise.all([
    confirmations().deleteMany({ userId: { $in: operatorIds } }),
    gestaoOperators().deleteMany({ userId: { $in: operatorIds } }),
    users().deleteMany({ _id: { $in: operatorIds.map((id) => new ObjectId(id)) } }),
  ])
}

describe.skipIf(!enabled)('protected subscription actions', () => {
  beforeAll(async () => {
    config.mexericaCloudSale.mode = 'simulated'
    await connectDb()
    await ensureStockIndexes()
    await ensureCheckoutIndexes()
    await setUpOperators()
  })

  afterAll(async () => {
    await removeFixtures()
    config.mexericaCloudSale.mode = previousMode
    await closeDb()
  })

  test('every action completes once and an identical retry is harmless', async () => {
    for (const spec of actionCases) {
      const fixture = await createPurchase({
        renewalStatus: spec.renewalStatus,
        operatorSuspended: spec.operatorSuspended,
      })
      const provider = providerFor(fixture)

      const app = makeApp(provider)
      const body = makeCaseBody(fixture, spec.action, {
        cancelWhen: spec.cancelWhen,
        ...(spec.action === 'change_plan' ? { people: 3 } : {}),
      })
      const { confirmed } = await finishPreview(app, body)
      const first = await post(app, '/v1/billing/act', confirmed)
      const firstBody = (await first.json()) as Record<string, unknown>

      expect(first.status).toBe(200)
      expect(firstBody.status).toBe('done')

      const repeated = await post(app, '/v1/billing/act', confirmed)

      expect(repeated.status).toBe(200)
      expect(await repeated.json()).toEqual(firstBody)
      expect(provider.effects.size).toBe(1)
      expect(await cloudHistory().find({ purchase: fixture.purchaseId }).toArray()).toHaveLength(1)
      const savedSale = await cloudCheckouts().findOne({ _id: fixture.purchaseId })
      const savedOrders = await stockOrders().find({ purchaseId: fixture.purchaseId }).toArray()

      expect(savedSale?.billingActionId).toBeUndefined()
      expect(
        savedOrders.every(
          (order) => JSON.stringify(order.quote) === JSON.stringify(savedSale?.quote),
        ),
      ).toBe(true)
    }
  })

  test('a provider failure before or after acting retries every command with the same key', async () => {
    for (const spec of actionCases) {
      for (const failure of ['before', 'after'] as const) {
        const fixture = await createPurchase({
          renewalStatus: spec.renewalStatus,
          operatorSuspended: spec.operatorSuspended,
        })
        const provider = providerFor(fixture)

        provider.setBehavior(failure)
        const app = makeApp(provider)
        const body = makeCaseBody(fixture, spec.action, {
          cancelWhen: spec.cancelWhen,
          ...(spec.action === 'change_plan' ? { people: 3 } : {}),
        })
        const { confirmed } = await finishPreview(app, body)
        const pending = await post(app, '/v1/billing/act', confirmed)

        expect(pending.status).toBe(202)
        expect(((await pending.json()) as { status: string }).status).toBe('pending')
        const saved = await cloudBillingActions().findOne({ purchaseId: fixture.purchaseId })

        expect(saved?.status).toBe('pending')
        await advancePendingBillingActions(provider, NOW, keepMs)
        const completed = await cloudBillingActions().findOne({ purchaseId: fixture.purchaseId })

        expect(completed?.status).toBe('done')
        expect(provider.effects.size).toBe(1)
        expect(provider.calls).toHaveLength(2)
        expect(provider.calls[0]?.key).toBe(provider.calls[1]?.key)
        expect(await cloudHistory().find({ purchase: fixture.purchaseId }).toArray()).toHaveLength(
          1,
        )
      }
    }
  })

  test('upsize reserves a free computer first and makes no provider call when stock is empty', async () => {
    for (const hasStock of [false, true]) {
      const fixture = await createPurchase()
      const provider = providerFor(fixture)

      provider.previews.set(4, quote(4, 120, 2))
      if (hasStock) await addMachine(fixture.teamId, `${tag}-upsize-${randomUUID()}`)
      const app = makeApp(provider)
      const { confirmed } = await finishPreview(app, actionBody(fixture, 'change_plan'))
      const response = await post(app, '/v1/billing/act', confirmed)

      if (!hasStock) {
        expect(response.status).toBe(409)
        expect(await response.json()).toMatchObject({ error: { code: 'no_stock' } })
        expect(provider.calls).toHaveLength(0)
        expect(await cloudBillingActions().findOne({ purchaseId: fixture.purchaseId })).toBeNull()
        expect(await stockOrders().countDocuments({ purchaseId: fixture.purchaseId })).toBe(1)
        expect((await cloudCheckouts().findOne({ _id: fixture.purchaseId }))?.quote).toEqual(
          fixture.quote,
        )
        continue
      }

      expect(response.status).toBe(200)
      expect(((await response.json()) as { status?: string }).status).toBe('done')
      expect(provider.calls).toHaveLength(1)
      expect(await stockOrders().countDocuments({ purchaseId: fixture.purchaseId })).toBe(2)
      const sale = await cloudCheckouts().findOne({ _id: fixture.purchaseId })
      const orders = await stockOrders().find({ purchaseId: fixture.purchaseId }).toArray()

      expect(sale?.quote).toEqual(quote(4, 120, 2))
      expect(
        orders.every((order) => JSON.stringify(order.quote) === JSON.stringify(sale?.quote)),
      ).toBe(true)
      await confirmExpandedPurchase(fixture, provider, quote(4, 120, 2))
      const worker = await advancePendingCheckouts(provider, NOW)
      const delivered = await stockOrders().find({ purchaseId: fixture.purchaseId }).toArray()

      expect(worker.failed).toEqual([])
      expect(delivered.every((order) => order.status === 'linked')).toBe(true)
    }
  })

  test('a refused plan change frees the purchase and the computer it had reserved', async () => {
    const fixture = await createPurchase()
    const provider = providerFor(fixture)
    const applies = provider.changePlan!

    provider.previews.set(4, quote(4, 120, 2))
    const machineId = await addMachine(fixture.teamId, `${tag}-refused-${randomUUID()}`)
    const app = makeApp(provider)
    const change = async () => {
      const { confirmed } = await finishPreview(app, actionBody(fixture, 'change_plan'))

      return [
        await post(app, '/v1/billing/act', confirmed),
        await post(app, '/v1/billing/act', confirmed),
      ]
    }

    provider.changePlan = async () => ({ status: 'refused' })
    const before = await cloudCheckouts().findOne({ _id: fixture.purchaseId })

    for (const response of await change()) {
      expect(response.status).toBe(409)
      expect(await response.json()).toMatchObject({ error: { code: 'provider_refused' } })
    }
    const after = await cloudCheckouts().findOne({ _id: fixture.purchaseId })

    expect(after).toEqual({ ...before!, lastBillingActionId: after!.lastBillingActionId! })
    expect(await stockOrders().countDocuments({ purchaseId: fixture.purchaseId })).toBe(1)
    expect((await stockMachines().findOne({ _id: machineId }))?.orderId).toBeUndefined()
    expect(await cloudHistory().countDocuments({ purchase: fixture.purchaseId })).toBe(0)

    provider.changePlan = applies
    for (const response of await change()) expect(response.status).toBe(200)
    expect(await stockOrders().countDocuments({ purchaseId: fixture.purchaseId })).toBe(2)
    // Its delivery is another test's subject.
    await cloudCheckouts().deleteOne({ _id: fixture.purchaseId })
  })

  test('a refused cancellation stays pending, and the worker ends it later', async () => {
    const fixture = await createPurchase()
    const provider = providerFor(fixture)
    const applies = provider.cancel!
    const app = makeApp(provider)
    const { confirmed } = await finishPreview(app, actionBody(fixture, 'cancel'))
    const pending = async () =>
      (await cloudCheckouts().findOne({ _id: fixture.purchaseId }))?.billingActionId

    provider.cancel = async () => ({ status: 'refused' })
    const refused = await post(app, '/v1/billing/act', confirmed)

    expect(refused.status).toBe(202)
    expect(await pending()).toBeDefined()

    provider.cancel = applies
    await advancePendingBillingActions(provider, NOW, 1)
    expect((await post(app, '/v1/billing/act', confirmed)).status).toBe(200)
    expect(await pending()).toBeUndefined()
    expect(provider.calls).toHaveLength(1)
  })

  test('a paid upsize is delivered by the existing worker and added to renewal state', async () => {
    const fixture = await createPurchase()
    const provider = providerFor(fixture)
    const expandedQuote = quote(4, 120, 2)

    provider.previews.set(4, expandedQuote)
    await addMachine(fixture.teamId, `${tag}-delivery-${randomUUID()}`)
    const app = makeApp(provider)
    const { confirmed } = await finishPreview(app, actionBody(fixture, 'change_plan'))
    const applied = await post(app, '/v1/billing/act', confirmed)

    expect(applied.status).toBe(200)
    const saleBeforeDelivery = await cloudCheckouts().findOne({ _id: fixture.purchaseId })

    expect(saleBeforeDelivery?.expansionDeliveryPending).toBe(true)
    expect(saleBeforeDelivery?.billingActionId).toBeUndefined()
    await confirmExpandedPurchase(fixture, provider, expandedQuote)

    const worker = await advancePendingCheckouts(provider, NOW)
    const deliveredSale = await cloudCheckouts().findOne({ _id: fixture.purchaseId })
    const deliveredOrders = await stockOrders().find({ purchaseId: fixture.purchaseId }).toArray()

    expect(worker.checked).toBe(1)
    expect(worker.failed).toEqual([])
    expect(deliveredOrders).toHaveLength(2)
    expect(deliveredOrders.every((order) => order.status === 'linked')).toBe(true)
    expect(deliveredOrders.every((order) => sameQuote(order.quote, expandedQuote))).toBe(true)
    expect(deliveredSale?.renewal?.allocations).toHaveLength(2)
    expect(
      deliveredSale?.renewal?.allocations.every((allocation) =>
        sameQuote(allocation.quote, expandedQuote),
      ),
    ).toBe(true)
  })

  test('a lower plan stays scheduled until renewal and can be undone first', async () => {
    const fixture = await createPurchase()
    const provider = providerFor(fixture)
    const lowerQuote = quote(2, 60, 1, 2)

    provider.previews.set(2, lowerQuote)
    const app = makeApp(provider)
    const downRequest = { ...actionBody(fixture, 'change_plan'), people: 2 }
    const { confirmed: down } = await finishPreview(app, downRequest)
    const scheduled = await post(app, '/v1/billing/act', down)
    const saleBeforeRenewal = await cloudCheckouts().findOne({ _id: fixture.purchaseId })
    const readingBefore = await readLinkedSubscription(saleBeforeRenewal!, 60_000)

    expect(scheduled.status).toBe(200)
    expect(saleBeforeRenewal?.quote).toEqual(fixture.quote)
    expect(saleBeforeRenewal?.scheduledChange?.quote).toEqual(lowerQuote)
    expect(readingBefore?.subscription.allocation.quote).toEqual(fixture.quote)
    expect((await stockOrders().findOne({ _id: fixture.purchaseId }))?.quote).toEqual(fixture.quote)

    const renewalAt = new Date(periodEnd.getTime() + 1_000)
    const nextCycle = {
      subscriptionId: saleBeforeRenewal!.renewal!.cycle.subscriptionId,
      invoiceId: `invoice-${randomUUID()}`,
      periodStart: periodEnd,
      periodEnd: new Date(periodEnd.getTime() + 30 * 24 * 60 * 60_000),
    }
    const renewalPorts: RenewalPorts = {
      graceMs: 60_000,
      keepMs,
      read: async () => ({
        cycle: nextCycle,
        stripe: {
          ...nextCycle,
          orderId: fixture.purchaseId,
          customerId: saleBeforeRenewal!.session!.stripeCustomerId,
          quote: lowerQuote,
          amountPaidMinor: lowerQuote.amountMinor,
          paidAt: renewalAt,
          settlement: 'paid',
          subscriptionActive: true,
        },
        autumn: {
          ...nextCycle,
          customerId: fixture.teamId,
          planId: lowerQuote.planId,
          version: lowerQuote.version,
          granted: true,
        },
      }),
    }

    expect(await advanceCloudRenewal(fixture.purchaseId, renewalPorts, renewalAt)).toBe(true)
    const saleAfterRenewal = await cloudCheckouts().findOne({ _id: fixture.purchaseId })
    const ordersAfterRenewal = await stockOrders()
      .find({ purchaseId: fixture.purchaseId })
      .toArray()
    const readingAfter = await readLinkedSubscription(saleAfterRenewal!, 60_000)

    expect(saleAfterRenewal?.scheduledChange).toBeUndefined()
    expect(saleAfterRenewal?.quote).toEqual(lowerQuote)
    expect(ordersAfterRenewal.every((order) => sameQuote(order.quote, lowerQuote))).toBe(true)
    expect(
      saleAfterRenewal?.renewal?.allocations.every((allocation) =>
        sameQuote(allocation.quote, lowerQuote),
      ),
    ).toBe(true)
    expect(readingAfter?.subscription.allocation.quote).toEqual(lowerQuote)

    const undoFixture = await createPurchase()
    const undoProvider = providerFor(undoFixture)

    undoProvider.previews.set(2, lowerQuote)
    const undoApp = makeApp(undoProvider)
    const { confirmed: lower } = await finishPreview(undoApp, {
      ...actionBody(undoFixture, 'change_plan'),
      people: 2,
    })

    expect((await post(undoApp, '/v1/billing/act', lower)).status).toBe(200)
    undoProvider.previews.set(3, undoFixture.quote)
    const { confirmed: undo } = await finishPreview(undoApp, {
      ...actionBody(undoFixture, 'change_plan'),
      people: 3,
    })

    expect((await post(undoApp, '/v1/billing/act', undo)).status).toBe(200)
    const undoneSale = await cloudCheckouts().findOne({ _id: undoFixture.purchaseId })
    const undoneOrders = await stockOrders().find({ purchaseId: undoFixture.purchaseId }).toArray()

    expect(undoneSale?.scheduledChange).toBeUndefined()
    expect(undoneSale?.quote).toEqual(undoFixture.quote)
    expect(undoneOrders.every((order) => sameQuote(order.quote, undoFixture.quote))).toBe(true)
    expect(undoProvider.scheduledQuote).toBeUndefined()
  })

  test('plan changes below seats or computers in use are rejected with the affected computer', async () => {
    const seats = await createPurchase()
    const seatsProvider = providerFor(seats)

    seatsProvider.previews.set(1, quote(1, 20))
    const seatsApp = makeApp(seatsProvider)
    const seatsPreview = await previewAction(seatsApp, {
      ...actionBody(seats, 'change_plan'),
      people: 1,
    })

    expect(seatsPreview.response.status).toBe(409)
    expect(seatsPreview.body).toMatchObject({ error: { code: 'seats_in_use' } })
    expect(seatsProvider.calls).toHaveLength(0)

    const computers = await createPurchase({ units: 2 })
    const computersProvider = providerFor(computers)

    computersProvider.previews.set(2, quote(2, 60, 1))
    const computersApp = makeApp(computersProvider)
    const request = { ...actionBody(computers, 'change_plan'), people: 2 }
    const computersPreview = await previewAction(computersApp, request)

    expect(computersPreview.response.status).toBe(409)
    expect(computersPreview.body).toMatchObject({
      error: { code: 'computers_in_use', computers: [computers.orders[1]!.deviceId] },
    })
    expect(computersProvider.calls).toHaveLength(0)
  })

  test('stale state and an unrecognized team name cannot be confirmed', async () => {
    const fixture = await createPurchase()
    const provider = providerFor(fixture)
    const app = makeApp(provider)
    const body = actionBody(fixture, 'suspend')
    const { confirmed } = await finishPreview(app, body)

    await stockOrders().updateOne(
      { _id: fixture.orders[0]!._id },
      { $set: { 'access.revision': 2 } },
    )
    const stale = await post(app, '/v1/billing/act', confirmed)

    expect(stale.status).toBe(409)
    expect(await stale.json()).toMatchObject({ error: { code: 'changed' } })
    expect(provider.calls).toHaveLength(0)

    const wrongNameBody = { ...actionBody(fixture, 'suspend'), teamName: 'A different team' }
    const wrongName = await previewAction(app, wrongNameBody)

    expect(wrongName.response.status).toBe(409)
    expect(wrongName.body).toMatchObject({ error: { code: 'team_name_mismatch' } })

    for (const changedField of ['renewal.revision', 'quote.version'] as const) {
      const changedFixture = await createPurchase()
      const changedProvider = providerFor(changedFixture)
      const changedApp = makeApp(changedProvider)
      const { confirmed: changeAttempt } = await finishPreview(
        changedApp,
        actionBody(changedFixture, 'suspend'),
      )

      await cloudCheckouts().updateOne(
        { _id: changedFixture.purchaseId },
        { $inc: { [changedField]: 1 } },
      )
      const changed = await post(changedApp, '/v1/billing/act', changeAttempt)

      expect(changed.status).toBe(409)
      expect(await changed.json()).toMatchObject({ error: { code: 'changed' } })
      expect(changedProvider.calls).toHaveLength(0)
    }
  })

  test('expired, reused, and action-mismatched confirmations are rejected', async () => {
    const fixture = await createPurchase()
    const provider = providerFor(fixture)
    const app = makeApp(provider)
    const firstBody = actionBody(fixture, 'suspend')
    const { confirmed: first } = await finishPreview(app, firstBody)

    const expired = await post(app, '/v1/billing/act', {
      ...first,
      expiresAt: new Date(NOW.getTime() - 1).toISOString(),
    })

    expect(expired.status).toBe(409)
    expect(await expired.json()).toMatchObject({ error: { code: 'not_confirmed' } })
    const done = await post(app, '/v1/billing/act', first)

    expect(done.status).toBe(200)
    const nextBody = actionBody(fixture, 'resume', `next-${randomUUID()}`)

    await stockOrders().updateOne(
      { _id: fixture.orders[0]!._id },
      { $set: { 'access.operatorSuspendedAt': NOW } },
    )
    const nextPreview = await finishPreview(app, nextBody)
    const reused = await post(app, '/v1/billing/act', {
      ...nextPreview.confirmed,
      ticket: first.ticket,
    })

    expect(reused.status).toBe(409)
    expect(await reused.json()).toMatchObject({ error: { code: 'not_confirmed' } })

    const cancelBody = actionBody(fixture, 'cancel')
    const cancel = await finishPreview(app, cancelBody)
    const suspendBody = actionBody(fixture, 'suspend', `another-${randomUUID()}`)
    const suspend = await finishPreview(app, suspendBody)
    const wrongAction = await post(app, '/v1/billing/act', {
      ...suspend.confirmed,
      ticket: (cancel.preview.confirmation as { ticket: string }).ticket,
    })

    expect(wrongAction.status).toBe(409)
    expect(await wrongAction.json()).toMatchObject({ error: { code: 'not_confirmed' } })
  })

  test('two operators cannot start actions on one purchase, and customer resume sees busy', async () => {
    const fixture = await createPurchase({ renewalStatus: 'retained', operatorSuspended: true })
    const provider = providerFor(fixture)

    provider.setBehavior('pending')
    const app = makeApp(provider)
    const aBody = actionBody(fixture, 'resume')
    const bBody = actionBody(fixture, 'resume', `operator-b-${randomUUID()}`)
    const [{ confirmed: a }, { confirmed: b }] = await Promise.all([
      finishPreview(app, aBody),
      finishPreview(app, bBody, tokenB),
    ])
    const [aResult, bResult] = await Promise.all([
      post(app, '/v1/billing/act', a),
      post(app, '/v1/billing/act', b, tokenB),
    ])
    const responses = [aResult, bResult]
    const statuses = await Promise.all(responses.map(async (response) => response.status))

    expect(statuses.toSorted((left, right) => left - right)).toEqual([202, 409])
    const action = await cloudBillingActions().findOne({ purchaseId: fixture.purchaseId })

    expect(action?.status).toBe('pending')
    expect(provider.calls).toHaveLength(1)

    await expect(
      import('../cloud-customer/resume-purchase').then(({ resumeCloudPurchase }) =>
        resumeCloudPurchase(
          {
            teamId: fixture.teamId,
            userId: fixture.ownerId,
            request: {} as never,
          },
          { salePorts: provider, now: () => NOW } as never,
        ),
      ),
    ).rejects.toMatchObject({ code: 'busy', status: 409 })

    provider.setBehavior('normal')
    await advancePendingBillingActions(provider, NOW, keepMs)
    expect((await cloudBillingActions().findOne({ purchaseId: fixture.purchaseId }))?.status).toBe(
      'done',
    )
  })

  test('operator and payment suspensions clear independently in either order', async () => {
    const sessions = {
      bus: { publish: async () => undefined },
      presence: { get: async () => null },
    } as never

    for (const order of ['payment-first', 'operator-first'] as const) {
      const fixture = await createPurchase({ operatorSuspended: true })
      const allocation = fixture.orders[0]!
      const suspendCommand = {
        id: `payment-suspend-${randomUUID()}`,
        kind: 'suspend',
        revision: 2,
        orderId: allocation._id,
        teamId: fixture.teamId,
        deviceId: allocation.deviceId,
        machineId: allocation.machineId,
        generation: 1,
      }

      await cloudCheckouts().updateOne(
        { _id: fixture.purchaseId },
        {
          $set: {
            'renewal.status': 'suspended',
            'renewal.revision': 2,
            'renewal.pending': [suspendCommand],
          },
        },
      )
      await applyRenewalAccess(suspendCommand as never, NOW, sessions)

      const device = {
        userId: fixture.ownerId,
        deviceId: allocation.deviceId,
        box: { provider: 'stock', teamId: fixture.teamId, createdBy: fixture.ownerId },
      } as never

      expect(await stockDenial(device)).toBe('suspended')
      expect(await customerSubscription(fixture.teamId, 60_000, NOW)).toMatchObject({
        kind: 'subscription',
        status: 'blocked',
      })
      const resumeCommand = {
        ...suspendCommand,
        id: `payment-resume-${randomUUID()}`,
        kind: 'resume',
        revision: 3,
      }

      await cloudCheckouts().updateOne(
        { _id: fixture.purchaseId },
        {
          $set: {
            'renewal.status': 'active',
            'renewal.revision': 3,
            'renewal.pending': [resumeCommand],
          },
        },
      )
      const provider = providerFor(fixture)
      const app = makeApp(provider)

      if (order === 'payment-first') {
        await applyRenewalAccess(resumeCommand as never, NOW, sessions)
        const orderAfterPayment = await stockOrders().findOne({ _id: allocation._id })

        expect(orderAfterPayment?.access?.suspendedAt).toBeUndefined()
        expect(orderAfterPayment?.access?.operatorSuspendedAt).toEqual(NOW)
        expect(await stockDenial(device)).toBe('suspended')
      }

      const { preview, confirmed } = await finishPreview(app, actionBody(fixture, 'resume'))

      expect(preview.paymentSuspended).toBe(order === 'operator-first')
      expect((await post(app, '/v1/billing/act', confirmed)).status).toBe(200)
      expect(await stockDenial(device)).toBe(order === 'payment-first' ? null : 'suspended')

      if (order === 'operator-first')
        await applyRenewalAccess(resumeCommand as never, NOW, sessions)

      expect(await stockDenial(device)).toBeNull()
      const after = await stockOrders().findOne({ _id: allocation._id })
      const sale = await cloudCheckouts().findOne({ _id: fixture.purchaseId })

      expect(after?.access?.operatorSuspendedAt).toBeUndefined()
      expect(after?.access?.suspendedAt).toBeUndefined()
      expect(sale?.renewal?.status).toBe('active')
      expect(sale?.paymentConfirmedAt).toEqual(periodStart)
    }
  })
})

const quietSessions = {
  bus: { publish: async () => undefined },
  presence: { get: async () => null },
} as never

describe.skipIf(!enabled)('actions on a computer with no renewal history yet', () => {
  beforeAll(async () => {
    config.mexericaCloudSale.mode = 'simulated'
    await connectDb()
    await ensureStockIndexes()
    await ensureCheckoutIndexes()
    await setUpOperators()
  })

  afterAll(async () => {
    await removeFixtures()
    config.mexericaCloudSale.mode = previousMode
    await closeDb()
  })

  const fresh = async () => {
    const fixture = await createPurchase()

    await stockOrders().updateMany({ purchaseId: fixture.purchaseId }, { $unset: { access: '' } })

    return fixture
  }
  const act = async (
    fixture: Fixture,
    action: ActionKind,
    values: Record<string, unknown> = {},
    provider = providerFor(fixture),
  ) => {
    const app = makeApp(provider)
    const { confirmed } = await finishPreview(app, { ...actionBody(fixture, action), ...values })

    expect((await post(app, '/v1/billing/act', confirmed)).status).toBe(200)
  }
  const payment = async (fixture: Fixture, kind: 'suspend' | 'resume', revision: number) => {
    const order = fixture.orders[0]!

    const command = {
      id: randomUUID(),
      kind,
      revision,
      orderId: order._id,
      teamId: fixture.teamId,
      deviceId: order.deviceId,
      machineId: order.machineId,
      generation: 1,
    }

    await cloudCheckouts().updateOne(
      { _id: fixture.purchaseId },
      {
        $set: {
          'renewal.status': kind === 'suspend' ? 'suspended' : 'active',
          'renewal.revision': revision,
          'renewal.pending': [command],
        },
      },
    )
    await applyRenewalAccess(command, NOW, quietSessions)
  }
  const accessOf = async (fixture: Fixture) =>
    (await stockOrders().findOne({ _id: fixture.orders[0]!._id }))?.access

  test('an operator suspension never stops a later payment suspension or return', async () => {
    const fixture = await fresh()

    await act(fixture, 'suspend')
    await act(fixture, 'resume')
    await payment(fixture, 'suspend', 2)
    expect((await accessOf(fixture))?.suspendedAt).toEqual(NOW)
    await payment(fixture, 'resume', 3)
    expect(await accessOf(fixture)).toEqual({ revision: 3 })
  })

  test('a purchase ended now comes back when it is paid again', async () => {
    const fixture = await fresh()

    await act(fixture, 'cancel', { when: 'now' })
    expect((await accessOf(fixture))?.suspendedAt).toEqual(NOW)
    await payment(fixture, 'resume', 4)
    expect(await accessOf(fixture)).toEqual({ revision: 4 })
  })

  const noticeOf = (sale: CheckoutRecord) => ({
    cycle: sale.renewal!.cycle,
    stripe: {
      ...sale.renewal!.cycle,
      orderId: sale._id,
      customerId: sale.session!.stripeCustomerId,
      quote: sale.quote,
      amountPaidMinor: sale.quote.amountMinor,
      paidAt: periodStart,
      settlement: 'paid',
      subscriptionActive: true,
      cancelAt: periodEnd,
    },
    autumn: {
      ...sale.renewal!.cycle,
      customerId: sale.teamId,
      planId: sale.quote.planId,
      version: sale.quote.version,
      granted: true,
      cancelAt: periodEnd,
    },
  })
  const reads = (value: unknown) => ({ graceMs: 60_000, keepMs, read: async () => value }) as never

  test('suspending closes what is open on the computer', async () => {
    const fixture = await createPurchase()
    const heard: string[] = []

    await tunnelBus().subscribe(
      holderChannel(fixture.ownerId, fixture.orders[0]!.deviceId),
      (message) => {
        heard.push(message)
      },
    )
    await act(fixture, 'suspend')
    await Bun.sleep(200)
    expect(heard).toEqual([JSON.stringify({ t: 'suspend' })])
  })

  test('a suspension is done only once the computer is confirmed closed', async () => {
    const fixture = await createPurchase()
    const provider = providerFor(fixture)
    const app = makeApp(provider)
    const device = [fixture.ownerId, fixture.orders[0]!.deviceId] as const
    const presence = runtimePresenceStore()

    await presence.claim(...device, 'open-tunnel', { conn: 'open-tunnel', seenAt: Date.now() })
    const { confirmed } = await finishPreview(app, actionBody(fixture, 'suspend'))

    expect((await post(app, '/v1/billing/act', confirmed)).status).toBe(202)
    expect((await accessOf(fixture))?.operatorSuspendedAt).toEqual(NOW)
    expect(
      (await cloudCheckouts().findOne({ _id: fixture.purchaseId }))?.billingActionId,
    ).toBeDefined()
    await presence.clear(...device, 'open-tunnel')
    await advancePendingBillingActions(provider, NOW, keepMs)
    expect(
      (await cloudCheckouts().findOne({ _id: fixture.purchaseId }))?.billingActionId,
    ).toBeUndefined()
    expect(new Set(provider.calls.map(({ key }) => key)).size).toBe(1)
  }, 15_000)

  test('undo returns to the state before the cancellation', async () => {
    const fixture = await createPurchase()
    const provider = providerFor(fixture)

    provider.setBehavior('after')
    const app = makeApp(provider)
    const { confirmed } = await finishPreview(app, actionBody(fixture, 'cancel'))

    expect((await post(app, '/v1/billing/act', confirmed)).status).toBe(202)
    const at = new Date(NOW.getTime() + 1000)
    const sale = await cloudCheckouts().findOne({ _id: fixture.purchaseId })

    await advanceCloudRenewal(fixture.purchaseId, reads(noticeOf(sale!)), at)
    await advancePendingBillingActions(provider, at, keepMs)
    await act(fixture, 'undo_cancel', {}, provider)
    const after = await cloudCheckouts().findOne({ _id: fixture.purchaseId })

    expect(after?.renewal?.status).toBe('active')
  })

  test('an undo confirmed after the period ends leaves the purchase free, and a paid invoice returns it', async () => {
    const fixture = await createPurchase({ renewalStatus: 'ending' })
    const provider = providerFor(fixture)
    const notices: (string | null)[] = []

    provider.notifyOperator = async (kind, orderId) => {
      if (kind === 'needs_person' && orderId === fixture.purchaseId) notices.push(orderId)
    }
    provider.setBehavior('after')
    const app = makeApp(provider)
    const { confirmed } = await finishPreview(app, actionBody(fixture, 'undo_cancel'))

    expect((await post(app, '/v1/billing/act', confirmed)).status).toBe(202)
    const at = new Date(periodEnd.getTime() + 1000)

    await advanceCloudRenewal(fixture.purchaseId, reads(null), at)
    await advancePendingBillingActions(provider, at, keepMs)
    const after = await cloudCheckouts().findOne({ _id: fixture.purchaseId })

    expect(after?.billingActionId).toBeUndefined()
    expect(after?.renewal?.status).toBe('retained')
    expect(notices).toEqual([fixture.purchaseId])
    const paidAt = new Date(at.getTime() + 1000)
    const next = {
      subscriptionId: after!.renewal!.cycle.subscriptionId,
      invoiceId: `invoice-${randomUUID()}`,
      periodStart: periodEnd,
      periodEnd: new Date(periodEnd.getTime() + 30 * 24 * 60 * 60_000),
    }
    const { stripe, autumn } = noticeOf(after!)

    await advanceCloudRenewal(
      fixture.purchaseId,
      reads({
        cycle: next,
        stripe: { ...stripe, ...next, paidAt, cancelAt: undefined },
        autumn: { ...autumn, ...next, cancelAt: undefined },
      }),
      new Date(paidAt.getTime() + 1000),
    )
    const returned = await cloudCheckouts().findOne({ _id: fixture.purchaseId })

    expect(returned?.renewal?.status).toBe('active')
    expect(returned?.renewal?.pending.some(({ kind }) => kind === 'resume')).toBe(true)
  })

  async function expanding() {
    const fixture = await createPurchase()
    const provider = providerFor(fixture)
    const expanded = quote(4, 120, 2)

    provider.previews.set(4, expanded)
    const machineId = await addMachine(fixture.teamId, `${tag}-extra-${randomUUID()}`)

    await act(fixture, 'change_plan', {}, provider)
    await confirmExpandedPurchase(fixture, provider, expanded)

    return { fixture, provider, machineId }
  }
  const extraOrder = (fixture: Fixture) =>
    stockOrders().findOne({ purchaseId: fixture.purchaseId, unit: 2 })

  test('a computer still being delivered is suspended with the others', async () => {
    const { fixture, provider } = await expanding()

    await act(fixture, 'suspend', {}, provider)
    await advancePendingCheckouts(provider, NOW)
    expect(await extraOrder(fixture)).toMatchObject({
      status: 'linked',
      access: { operatorSuspendedAt: NOW },
    })
    const refused = await previewAction(makeApp(provider), actionBody(fixture, 'change_plan'))

    expect(refused.response.status).toBe(409)
    expect(refused.body).toEqual({ error: { code: 'operator_suspended' } })
    await act(fixture, 'resume', {}, provider)
    expect((await extraOrder(fixture))?.access?.operatorSuspendedAt).toBeUndefined()
  })

  test('an extra computer that is not ready is replaced, calls a person, and never stops renewals', async () => {
    const { fixture, provider, machineId } = await expanding()
    const notices: (string | null)[] = []

    provider.notifyOperator = async (kind, orderId) => {
      if (kind === 'needs_person' && orderId === fixture.purchaseId) notices.push(orderId)
    }
    await stockMachines().updateOne({ _id: machineId }, { $set: { healthy: false } })
    await advancePendingCheckouts(provider, NOW)
    expect((await extraOrder(fixture))?.status).toBe('reserved')
    const sale = await cloudCheckouts().findOne({ _id: fixture.purchaseId })

    expect(await readLinkedSubscription(sale!, 60_000)).not.toBeNull()
    const ending = await previewAction(makeApp(provider), {
      ...actionBody(fixture, 'cancel'),
      when: 'now',
    })

    expect(ending.body).toEqual({ error: { code: 'busy' } })
    const later = new Date(NOW.getTime() + 61 * 60_000)

    await advancePendingCheckouts(provider, later)
    expect(notices).toEqual([fixture.purchaseId])
    const spare = await addMachine(fixture.teamId, `${tag}-spare-${randomUUID()}`)

    await stockMachines().updateOne({ _id: spare }, { $set: { lastSignalAt: later } })
    await advancePendingCheckouts(provider, later)
    expect(await extraOrder(fixture)).toMatchObject({ status: 'linked', machineId: spare })
    expect(
      (await cloudCheckouts().findOne({ _id: fixture.purchaseId }))?.expansionDeliveryPending,
    ).toBeUndefined()
  })
})
