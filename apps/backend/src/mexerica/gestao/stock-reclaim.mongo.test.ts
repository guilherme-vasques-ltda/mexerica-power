import { generateKeyPairSync, randomBytes, sign } from 'node:crypto'

import { afterAll, beforeAll, beforeEach, describe, expect, test } from 'bun:test'
import { ObjectId } from 'mongodb'

import { agentDevices, listTeamBoxes } from '@/lib/agent/devices/store'
import { closeDb, connectDb, db } from '@/lib/db'
import { sha256Hex } from '@/mexerica/sha256-hex'

import { SIGNAL_DOMAIN } from '../cloud-agent/contract'
import { issueEnrollment, redeemEnrollment } from '../cloud-agent/enrollment'
import { verifyMachineRequest } from '../cloud-agent/signal'
import { agentMachines } from '../cloud-agent/store'
import { stockDenial } from '../cloud-binding/gate'
import { endPreviousInstall } from '../cloud-binding/reinstall'
import { startRelocation } from '../cloud-binding/relocation'
import { applyRenewalAccess } from '../cloud-binding/renewal-access'
import {
  cloudCheckouts,
  cloudOperatorNotices,
  cloudSubscriptionEndings,
  ensureCheckoutIndexes,
} from '../cloud-checkout/store'
import { advancePendingCheckouts } from '../cloud-checkout/worker'
import { startCloudSubscription } from '../cloud-commerce/renewal'
import { deliverRenewalAction } from '../cloud-commerce/renewal-delivery'
import { advanceCloudRenewal } from '../cloud-commerce/renewal-events'
import { renewalRecord } from '../cloud-commerce/renewal-record'
import { receiveSignal, registerMachine } from '../cloud-stock/machines'
import { setStockMachine } from '../cloud-stock/operator'
import { linkPaidOrder, reserveMachine, teamOrder } from '../cloud-stock/orders'
import { reclaimStockMachine } from '../cloud-stock/reclaim'
import { confirmReentryWipe } from '../cloud-stock/reentry'
import { ensureStockIndexes, stockMachines, stockOrders } from '../cloud-stock/store'
import { MEXERICA_TEAM_DATA } from '../team-data/registry'

import { createGestaoApp } from './app'
import { KEY, NOW, OWNER_TOKEN } from './app-test-support'
import { gestaoAudit } from './audit'
import { CHANNEL_HEADERS, EMPTY_BODY_HASH, NonceMemory, channelText, signChannel } from './channel'
import { capabilitiesFor } from './contract'

import type { SessionDeps } from '../cloud-binding/sessions'
import type { ProviderCheckout, RetainedPaymentPort, SalePorts } from '../cloud-checkout/ports'
import type { RenewalPorts } from '../cloud-commerce/renewal-events'
import type { VerifyReentryWipe } from '../cloud-stock/reentry'

const enabled = Boolean(process.env.TEST_MONGODB_URI)
const OPERATOR_ID = 'op-stock-reclaim-test'
const USER_ID = 'u-stock-reclaim-test'
const KEEP_MS = 10_000
const GRACE_MS = 5_000
const SIZE = { vcpus: 4, memoryGb: 8, diskGb: 80 }
const NO_SESSIONS: SessionDeps = {
  bus: { publish: async () => undefined } as never,
  presence: { get: async () => false } as never,
}
const QUOTE = {
  offerId: 'box-4x8-v1',
  version: 1,
  billingCountry: 'ZZ',
  currency: 'xxx',
  amountMinor: 1,
  interval: 'month' as const,
  planId: 'plan-test',
  priceId: 'price-test',
}
const START = new Date(NOW.getTime() - 60_000)
const END = new Date(NOW.getTime() - 1)
const teamIds: ObjectId[] = []
const machineIds: string[] = []
const orderIds: string[] = []
const deviceIds: string[] = []

function paymentProvider(
  paymentAt: Date,
  events: string[] = [],
  payment: ProviderCheckout['payment'] = 'paid',
): RetainedPaymentPort {
  return {
    find: async (orderId) => {
      const sale = await cloudCheckouts().findOne({ _id: orderId })

      if (!sale?.session || !sale.cycle) return 'absent'
      const cycle = {
        ...sale.cycle,
        invoiceId: payment === 'pending' ? 'invoice-pending' : sale.cycle.invoiceId,
        periodStart: payment === 'paid' ? sale.cycle.periodStart : paymentAt,
        periodEnd: new Date(paymentAt.getTime() + 60_000),
      }

      return {
        ...sale.session,
        state: 'complete',
        payment,
        cycle,
        stripe: {
          ...cycle,
          orderId: sale._id,
          customerId: sale.session.stripeCustomerId,
          quote: sale.quote,
          amountPaidMinor: sale.quote.amountMinor,
          paidAt: payment === 'paid' ? paymentAt : null,
          settlement: payment === 'paid' ? 'paid' : 'pending',
          subscriptionActive: true,
        },
        autumn: null,
      }
    },
    notifyOperator: async (kind, orderId) => {
      events.push(`notify:${kind}:${orderId}`)
    },
  }
}

function keyPair() {
  const pair = generateKeyPairSync('ed25519')

  return { privateKey: pair.privateKey, publicKey: pair.publicKey.export({ format: 'jwk' }).x! }
}

function request(path: string, method: 'GET' | 'POST', at: Date, body?: object) {
  const text = body ? JSON.stringify(body) : ''
  const bodyHash = text ? sha256Hex(text) : EMPTY_BODY_HASH
  const fields = {
    method,
    target: path,
    timestamp: String(at.getTime()),
    nonce: randomBytes(16).toString('base64url'),
    bodyHash,
    session: OWNER_TOKEN,
    clientIp: '203.0.113.7',
  }
  const headers: Record<string, string> = {
    [CHANNEL_HEADERS.timestamp]: fields.timestamp,
    [CHANNEL_HEADERS.nonce]: fields.nonce,
    [CHANNEL_HEADERS.bodyHash]: fields.bodyHash,
    [CHANNEL_HEADERS.clientIp]: fields.clientIp,
    [CHANNEL_HEADERS.signature]: signChannel(KEY, channelText(fields)),
    [CHANNEL_HEADERS.session]: OWNER_TOKEN,
    ...(text ? { 'Content-Type': 'application/json' } : {}),
  }

  return new Request(`http://entry.internal${path}`, {
    method,
    headers,
    ...(text ? { body: text } : {}),
  })
}

function management(
  role: 'owner' | 'viewer' = 'owner',
  verifier = true,
  confirmReentry?: VerifyReentryWipe,
  paymentPort?: RetainedPaymentPort | null,
) {
  let now = NOW
  const events: string[] = []
  const records: unknown[] = []
  const provider =
    paymentPort === null ? undefined : (paymentPort ?? paymentProvider(START, events))
  const { app } = createGestaoApp({
    settings: () => ({ origin: 'https://panel.example.test', channelKeys: [KEY] }),
    authorize: () =>
      Promise.resolve({
        ok: true,
        session: { id: 's-stock-reclaim', userId: USER_ID, passkeyAt: NOW },
        operator: { id: OPERATOR_ID, userId: USER_ID, role },
        capabilities: capabilitiesFor(role),
      } as never),
    record: (record) => {
      events.push('audit')
      records.push(record)

      return Promise.resolve()
    },
    claimNonce: () => Promise.resolve('claimed'),
    nonces: new NonceMemory(),
    now: () => now,
    data: {
      stock: {
        ...(verifier
          ? {
              confirmEnrollment: async ({ action }) => action === 'stock.enroll',
              confirmReclaim: async ({ action, proof }) => {
                events.push('confirmation')

                return action === 'stock.reclaim' && proof === 'fictitious-passkey'
              },
              ...(confirmReentry ? { confirmReentry } : {}),
              ...(provider ? { paymentPort: provider } : {}),
              reclaim: (operator, machineId, reference, at) =>
                reclaimStockMachine(operator, machineId, reference, at, NO_SESSIONS, provider),
            }
          : {}),
      },
    },
  })

  return {
    app,
    events,
    records,
    setNow: (at: Date) => {
      now = at
    },
  }
}

async function team() {
  const _id = new ObjectId()
  const userId = new ObjectId()

  teamIds.push(_id)
  await db()
    .collection('teams')
    .insertOne({
      _id,
      name: 'Fictitious team',
      ownerID: userId,
      members: [{ userId, role: 'ADMINISTRATOR', joinedAt: NOW }],
      createdAt: NOW,
      updatedAt: NOW,
    })

  return { teamId: _id.toHexString(), userId: userId.toHexString() }
}

async function preparedMachine() {
  const machineId = await registerMachine(
    {
      provider: 'provider-a',
      providerRef: `contract-${randomBytes(3).toString('hex')}`,
      region: 'eu',
    },
    NOW,
  )

  machineIds.push(machineId)
  const oldKey = keyPair()
  const enrollment = await issueEnrollment(machineId, NOW)
  const enrolled = await redeemEnrollment(
    { code: enrollment.code, publicKey: oldKey.publicKey },
    NOW,
  )

  if (!enrolled) throw new Error('Expected the fictitious machine to enroll')
  await receiveSignal(
    { machineId, generation: enrolled.generation, healthy: true, size: SIZE },
    NOW,
  )
  await stockMachines().updateOne({ _id: machineId }, { $set: { verified: true } })

  return { machineId, oldKey, generation: enrolled.generation }
}

async function paidOrder(
  machineId: string,
  buyer = team(),
  attemptKey = randomBytes(8).toString('hex'),
) {
  const buyerTeam = await buyer
  const order = await reserveMachine({ ...buyerTeam, attemptKey, quote: QUOTE }, NOW)

  orderIds.push(order._id)
  const linked = await linkPaidOrder(
    order._id,
    async () => ({
      paid: true,
      granted: true,
      quote: QUOTE,
      periodStart: START,
      periodEnd: new Date(NOW.getTime() + 1_000),
    }),
    NOW,
  )
  const cycle = {
    subscriptionId: 'subscription-old',
    invoiceId: 'invoice-old',
    periodStart: START,
    periodEnd: END,
  }
  const sale = {
    _id: order._id,
    teamId: buyerTeam.teamId,
    attemptKey,
    machineId: order.machineId,
    generation: order.generation,
    quote: order.quote,
    units: [
      { orderId: order._id, unit: 1, machineId: order.machineId, generation: order.generation },
    ],
    phase: 'linked' as const,
    session: {
      checkoutId: 'checkout-fake',
      url: 'https://checkout.invalid/fake',
      stripeCustomerId: 'customer-fake',
      openedAt: START,
      expiresAt: new Date(END.getTime() + 1_000),
    },
    cycle,
    confirmedAt: START,
    paymentConfirmedAt: START,
    checkedAt: NOW,
    createdAt: START,
  }
  const active = startCloudSubscription(linked, sale, GRACE_MS)

  if (!active) throw new Error('Expected the fictitious order to start')
  const renewal = renewalRecord(
    undefined,
    { ...active, status: 'retained' },
    ['retain'],
    NOW,
    KEEP_MS,
  )

  deviceIds.push(linked.deviceId!)
  await cloudCheckouts().insertOne({ ...sale, renewal })
  const action = renewal.pending[0]!

  await applyRenewalAccess(
    {
      ...action,
      orderId: linked._id,
      teamId: linked.teamId,
      machineId: linked.machineId,
      generation: linked.generation,
      deviceId: linked.deviceId!,
    },
    NOW,
    NO_SESSIONS,
  )

  return { order: linked, buyerTeam, renewal, cycle }
}

const machineRequest = (pair: ReturnType<typeof keyPair>, at: Date) => {
  const body = JSON.stringify({ sentAt: at.getTime() })

  return {
    publicKey: pair.publicKey,
    body,
    signature: sign(null, Buffer.from(SIGNAL_DOMAIN + body), pair.privateKey).toString('base64url'),
  }
}

async function clean() {
  await Promise.all([
    cloudCheckouts().deleteMany({ _id: { $in: orderIds } }),
    cloudOperatorNotices().deleteMany({ orderId: { $in: orderIds } }),
    cloudSubscriptionEndings().deleteMany({ _id: { $in: orderIds } }),
    stockOrders().deleteMany({ _id: { $in: orderIds } }),
    stockMachines().deleteMany({ _id: { $in: machineIds } }),
    agentMachines().deleteMany({ _id: { $in: machineIds } }),
    agentDevices().deleteMany({ deviceId: { $in: deviceIds } }),
    db()
      .collection('teams')
      .deleteMany({ _id: { $in: teamIds } }),
    gestaoAudit().deleteMany({ operatorId: OPERATOR_ID }),
  ])
  teamIds.length = 0
  machineIds.length = 0
  orderIds.length = 0
  deviceIds.length = 0
}

describe.skipIf(!enabled)('reclaiming retained machines', () => {
  beforeAll(async () => {
    await connectDb()
    await Promise.all([ensureStockIndexes(), ensureCheckoutIndexes()])
  })

  beforeEach(clean)

  afterAll(async () => {
    await clean()
    await closeDb()
  })

  test('reclaim is unavailable until after keepUntil, then closes once and requires a new checked install', async () => {
    const machine = await preparedMachine()
    const { order, buyerTeam, renewal } = await paidOrder(machine.machineId)
    const fallbackMachine = await preparedMachine()

    await stockMachines().updateOne(
      { _id: fallbackMachine.machineId },
      { $set: { createdAt: new Date(NOW.getTime() - 1_000) } },
    )
    const manager = management()
    const keepUntil = renewal.keepUntil!
    const body = {
      id: machine.machineId,
      reference: (await stockMachines().findOne({ _id: machine.machineId }))!.providerRef,
      passkey: 'fictitious-passkey',
    }
    const get = async (at: Date) => {
      manager.setNow(at)
      const response = await manager.app.fetch(request('/v1/stock/reclaimable', 'GET', at))

      return { status: response.status, body: (await response.json()) as { machines: unknown[] } }
    }
    const post = async (at: Date) => {
      manager.setNow(at)
      const response = await manager.app.fetch(request('/v1/stock/reclaim', 'POST', at, body))

      return { status: response.status, body: (await response.json()) as Record<string, unknown> }
    }
    const before = new Date(keepUntil.getTime() - 1_000)
    const after = new Date(keepUntil.getTime() + 1_000)

    expect((await get(before)).body.machines).toEqual([])
    expect((await post(before)).body).toEqual({ error: { code: 'not_reclaimable' } })
    expect((await get(after)).body.machines).toHaveLength(1)
    expect(manager.events.slice(0, 2)).toEqual(['audit', 'audit'])
    const reclaimed = await post(after)

    expect(reclaimed.status).toBe(200)
    expect(reclaimed.body).toMatchObject({ machineId: machine.machineId, alreadyReclaimed: false })
    expect(manager.events.slice(-2)).toEqual(['audit', 'confirmation'])
    const savedMachine = await stockMachines().findOne({ _id: machine.machineId })
    const savedOrder = await stockOrders().findOne({ _id: order._id })

    expect(savedMachine).toMatchObject({
      generation: machine.generation + 1,
      verified: false,
      reentryRequired: true,
      reentryGeneration: machine.generation + 1,
    })
    expect(savedMachine?.orderId).toBeUndefined()
    expect(savedOrder).toMatchObject({ status: 'closed', closedAt: after })
    expect(await teamOrder(buyerTeam.teamId)).toBeNull()
    expect(
      await stockDenial(
        (await agentDevices().findOne({ userId: order.userId, deviceId: order.deviceId }))!,
      ),
    ).toBe('ended')
    await expect(
      verifyMachineRequest(machineRequest(machine.oldKey, after), SIGNAL_DOMAIN, after),
    ).rejects.toMatchObject({
      code: 'unknown_machine',
    })

    const repeated = await post(after)

    expect(repeated.status).toBe(200)
    expect(repeated.body).toMatchObject({
      alreadyReclaimed: true,
      generation: machine.generation + 1,
    })
    expect((await stockMachines().findOne({ _id: machine.machineId }))?.generation).toBe(
      machine.generation + 1,
    )
    const repurchase = await reserveMachine(
      { ...buyerTeam, attemptKey: 'same-team-after-reclaim', quote: QUOTE },
      after,
    )

    orderIds.push(repurchase._id)
    expect(repurchase.machineId).toBe(fallbackMachine.machineId)
    expect(await teamOrder(buyerTeam.teamId)).toMatchObject({ _id: repurchase._id })

    await expect(issueEnrollment(machine.machineId, after)).rejects.toMatchObject({
      code: 'isolation_unproven',
    })
    await expect(
      setStockMachine(
        { id: OPERATOR_ID, role: 'owner' },
        machine.machineId,
        { verified: true },
        after,
      ),
    ).rejects.toMatchObject({ code: 'isolation_unproven' })
    const entryVerifier: VerifyReentryWipe = async (evidence) => {
      const current = await stockMachines().findOne({ _id: machine.machineId })

      return (
        evidence.machineId === machine.machineId &&
        evidence.generation === current?.reentryGeneration &&
        evidence.method === 'wiped' &&
        evidence.reference === 'wipe-ticket-001' &&
        evidence.operatorId === OPERATOR_ID &&
        evidence.at.getTime() === after.getTime()
      )
    }
    const entry = management('owner', true, entryVerifier)

    entry.setNow(after)
    const stock = await stockMachines().findOne({ _id: machine.machineId })
    const enroll = (wipeEvidence?: object) =>
      entry.app.fetch(
        request('/v1/stock/enroll', 'POST', after, {
          id: machine.machineId,
          reference: stock!.providerRef,
          passkey: 'fictitious-passkey',
          ...(wipeEvidence ? { wipeEvidence } : {}),
        }),
      )
    const missingEvidence = await enroll()

    expect(missingEvidence.status).toBe(400)
    const wrongMachine = await enroll({
      machineId: '00000000-0000-4000-8000-000000000000',
      generation: stock!.reentryGeneration,
      method: 'wiped',
      reference: 'wipe-ticket-001',
    })

    expect(wrongMachine.status).toBe(409)
    const wrongGeneration = await enroll({
      machineId: machine.machineId,
      generation: stock!.reentryGeneration! + 1,
      method: 'wiped',
      reference: 'wipe-ticket-001',
    })

    expect(wrongGeneration.status).toBe(409)
    const issued = await enroll({
      machineId: machine.machineId,
      generation: stock!.reentryGeneration,
      method: 'wiped',
      reference: 'wipe-ticket-001',
    })
    const pendingEnrollment = (await issued.json()) as { code: string }

    expect(issued.status).toBe(200)
    expect(
      (await stockMachines().findOne({ _id: machine.machineId }))?.reentryIsolation,
    ).toMatchObject({
      machineId: machine.machineId,
      generation: machine.generation + 1,
      method: 'wiped',
      reference: 'wipe-ticket-001',
      operatorId: OPERATOR_ID,
      at: after,
    })
    await expect(
      setStockMachine(
        { id: OPERATOR_ID, role: 'owner' },
        machine.machineId,
        { verified: true },
        after,
      ),
    ).rejects.toMatchObject({ code: 'install_not_enrolled' })
    const newKey = keyPair()

    expect(
      await redeemEnrollment({ code: pendingEnrollment.code, publicKey: newKey.publicKey }, after),
    ).toMatchObject({ generation: machine.generation + 2 })
    await expect(
      setStockMachine(
        { id: OPERATOR_ID, role: 'owner' },
        machine.machineId,
        { verified: true },
        after,
      ),
    ).rejects.toMatchObject({ code: 'install_not_healthy' })
    await receiveSignal(
      {
        machineId: machine.machineId,
        generation: machine.generation + 2,
        healthy: true,
        size: SIZE,
      },
      after,
    )
    await setStockMachine(
      { id: OPERATOR_ID, role: 'owner' },
      machine.machineId,
      { verified: true },
      after,
    )
    expect(
      (await stockMachines().findOne({ _id: machine.machineId }))?.reentryRequired,
    ).toBeUndefined()

    const secondTeam = await team()
    const secondOrder = await reserveMachine(
      { ...secondTeam, attemptKey: 'second-team-attempt', quote: QUOTE },
      after,
    )

    orderIds.push(secondOrder._id)

    expect(secondOrder.machineId).toBe(machine.machineId)
    const secondLinked = await linkPaidOrder(
      secondOrder._id,
      async () => ({
        paid: true,
        granted: true,
        quote: QUOTE,
        periodStart: after,
        periodEnd: new Date(after.getTime() + 30 * 86_400_000),
      }),
      after,
    )

    expect(secondLinked.deviceId).not.toBe(order.deviceId)
    deviceIds.push(secondLinked.deviceId!)
    const secondBoxes = await listTeamBoxes(secondTeam.teamId)

    expect(secondBoxes.map(({ deviceId }) => deviceId)).toEqual([secondLinked.deviceId!])
    expect(secondBoxes.every(({ box }) => box?.teamId === secondTeam.teamId)).toBe(true)
    expect(secondBoxes.some(({ deviceId }) => deviceId === order.deviceId)).toBe(false)
  })

  test('the machine of a deleted team is given back only after its rows are gone, and needs a wipe', async () => {
    const machine = await preparedMachine()
    const { order } = await paidOrder(machine.machineId)
    const manager = management()
    const reference = (await stockMachines().findOne({ _id: machine.machineId }))!.providerRef
    const post = async (path: string, body: object) => {
      const response = await manager.app.fetch(request(path, 'POST', NOW, body))

      return { status: response.status, body: (await response.json()) as Record<string, unknown> }
    }
    const erased = async () => {
      const response = await manager.app.fetch(request('/v1/stock/reclaimable', 'GET', NOW))
      const body = (await response.json()) as { erased: { machineId: string }[] }

      return body.erased.some(({ machineId }) => machineId === machine.machineId)
    }
    const ask = { id: machine.machineId, reference, passkey: 'fictitious-passkey' }

    manager.setNow(NOW)
    expect(await erased()).toBe(false)
    expect((await post('/v1/stock/reclaim', ask)).body).toEqual({
      error: { code: 'not_reclaimable' },
    })
    await stockOrders().deleteMany({ teamId: order.teamId })
    expect(await erased()).toBe(false)
    expect((await post('/v1/stock/reclaim', ask)).status).toBe(409)
    for (const entry of MEXERICA_TEAM_DATA)
      if (entry.collection.startsWith('mexerica_cloud_')) await entry.eraseTeam?.(order.teamId)
    expect(await erased()).toBe(true)
    expect(
      (await post('/v1/stock/reclaim', { ...ask, reference: 'another-machine' })).body,
    ).toEqual({ error: { code: 'reference_mismatch' } })
    const answers = await Promise.all([
      post('/v1/stock/reclaim', ask),
      post('/v1/stock/reclaim', ask),
    ])

    expect(answers.filter(({ status }) => status === 200).length).toBeGreaterThan(0)
    const saved = await stockMachines().findOne({ _id: machine.machineId })

    expect(saved).toMatchObject({
      generation: machine.generation + 1,
      reentryGeneration: machine.generation + 1,
      reentryRequired: true,
      verified: false,
    })
    expect(saved).not.toHaveProperty('orderId')
    expect(await erased()).toBe(false)
    expect((await post('/v1/stock/enroll', ask)).body).toEqual({
      error: { code: 'isolation_evidence_required' },
    })
    expect((await post('/v1/stock/reclaim', ask)).body).toMatchObject({ alreadyReclaimed: true })
  })

  test('a new paid subscription before keepUntil resumes the same computer', async () => {
    const machine = await preparedMachine()
    const { order, renewal, cycle } = await paidOrder(machine.machineId)
    const due = new Date(renewal.keepUntil!.getTime() - 1_000)
    const next = {
      subscriptionId: 'subscription-new',
      invoiceId: 'invoice-new',
      periodStart: new Date(NOW.getTime() + 1_000),
      periodEnd: new Date(NOW.getTime() + 31 * 86_400_000),
    }
    const ports: RenewalPorts = {
      graceMs: GRACE_MS,
      keepMs: KEEP_MS,
      read: async () => ({
        cycle: next,
        stripe: {
          ...next,
          orderId: order._id,
          customerId: 'customer-fake',
          quote: order.quote,
          amountPaidMinor: QUOTE.amountMinor,
          paidAt: new Date(due.getTime() - 1),
          settlement: 'paid',
          subscriptionActive: true,
        },
        autumn: {
          ...next,
          customerId: order.teamId,
          planId: order.quote.planId,
          version: order.quote.version,
          granted: true,
        },
      }),
    }

    expect(cycle.subscriptionId).toBe('subscription-old')
    expect(await advanceCloudRenewal(order._id, ports, due)).toBe(true)
    const resumed = await cloudCheckouts().findOne({ _id: order._id })

    expect(resumed?.renewal).toMatchObject({ status: 'active', cycle: next })
    expect(resumed?.renewal?.keepUntil).toBeUndefined()
    expect(resumed?.renewal?.pending).toEqual(
      expect.arrayContaining([expect.objectContaining({ kind: 'resume', orderId: order._id })]),
    )
    expect(
      await deliverRenewalAction(
        order._id,
        (command) => applyRenewalAccess(command, due, NO_SESSIONS),
        due,
        1_000,
      ),
    ).toBe(true)
    const resumedOrder = await stockOrders().findOne({ _id: order._id })

    expect(resumedOrder?.machineId).toBe(machine.machineId)
    expect(resumedOrder?.deviceId).toBe(order.deviceId)
    expect(resumedOrder?.access).toMatchObject({ revision: 2 })
    expect(resumedOrder?.access?.suspendedAt).toBeUndefined()
    expect(renewal.keepUntil?.getTime()).toBe(NOW.getTime() + KEEP_MS)
  })

  test('reclaim requires an authoritative provider answer and a configured port', async () => {
    const machine = await preparedMachine()
    const { order, renewal } = await paidOrder(machine.machineId)
    const after = new Date(renewal.keepUntil!.getTime() + 1_000)
    const body = {
      id: machine.machineId,
      reference: (await stockMachines().findOne({ _id: machine.machineId }))!.providerRef,
      passkey: 'fictitious-passkey',
    }
    const absentPort = management('owner', true, undefined, null)

    absentPort.setNow(after)
    expect(
      (await absentPort.app.fetch(request('/v1/stock/reclaim', 'POST', after, body))).status,
    ).toBe(404)
    const base = paymentProvider(START)
    const failedPort = management('owner', true, undefined, {
      ...base,
      find: async () => {
        throw new Error('provider unavailable')
      },
    })

    failedPort.setNow(after)
    const failed = await failedPort.app.fetch(request('/v1/stock/reclaim', 'POST', after, body))

    expect(failed.status).toBe(409)
    expect(await failed.json()).toEqual({ error: { code: 'provider_unavailable' } })
    const unansweredPort = management('owner', true, undefined, {
      ...base,
      find: async () => 'absent',
    })

    unansweredPort.setNow(after)
    const unanswered = await unansweredPort.app.fetch(
      request('/v1/stock/reclaim', 'POST', after, body),
    )

    expect(unanswered.status).toBe(409)
    expect(await unanswered.json()).toEqual({ error: { code: 'provider_unavailable' } })
    expect((await cloudCheckouts().findOne({ _id: order._id }))?.paymentReview).toBeUndefined()
  })

  test('a reclaim in progress cannot start a relocation', async () => {
    const machine = await preparedMachine()
    const { order, buyerTeam } = await paidOrder(machine.machineId)
    const destination = await preparedMachine()
    const at = new Date(NOW.getTime() + 1)

    await stockOrders().updateOne({ _id: order._id }, { $set: { reclaimingAt: at } })
    await expect(
      startRelocation(
        { id: OPERATOR_ID, role: 'owner' },
        {
          teamId: buyerTeam.teamId,
          orderId: order._id,
          target: { machineId: destination.machineId, generation: destination.generation },
          restoreId: 'restore-reclaim-race',
        },
        at,
      ),
    ).rejects.toMatchObject({ code: 'relocation_changed' })
    expect((await stockOrders().findOne({ _id: order._id }))?.relocation).toBeUndefined()
    expect((await stockMachines().findOne({ _id: destination.machineId }))?.orderId).toBeUndefined()
  })

  test('ending an install uses its device owner and retires the old Box', async () => {
    const machine = await preparedMachine()
    const { order, buyerTeam } = await paidOrder(machine.machineId)
    const device = await agentDevices().findOne({
      deviceId: order.deviceId,
      'box.teamId': buyerTeam.teamId,
    })

    if (!device) throw new Error('Expected the delivered stock device')
    await stockOrders().updateOne({ _id: order._id }, { $set: { userId: '' } })
    await stockMachines().updateOne(
      { _id: machine.machineId },
      { $set: { generation: order.generation + 1 } },
    )
    let connected = true
    const tunnelOwners: string[] = []
    const sessions: SessionDeps = {
      bus: {
        publish: async () => {
          connected = false
        },
      } as never,
      presence: {
        get: async (userId: string) => {
          tunnelOwners.push(userId)

          return connected
        },
      } as never,
    }

    await endPreviousInstall(machine.machineId, sessions)

    expect(tunnelOwners).toEqual([device.userId])
    expect(
      (await agentDevices().findOne({ userId: device.userId, deviceId: order.deviceId }))?.box,
    ).toMatchObject({ retiredAt: expect.any(Date) })
    expect(
      (await listTeamBoxes(buyerTeam.teamId)).some(({ deviceId }) => deviceId === order.deviceId),
    ).toBe(true)
  })

  test('paid or pending after keepUntil is reviewed and notified once before reclaim', async () => {
    const machine = await preparedMachine()
    const { order, renewal } = await paidOrder(machine.machineId)
    const after = new Date(renewal.keepUntil!.getTime() + 1_000)
    const notifications: string[] = []
    const manager = management(
      'owner',
      true,
      undefined,
      paymentProvider(new Date(renewal.keepUntil!.getTime() + 1), notifications),
    )
    const body = {
      id: machine.machineId,
      reference: (await stockMachines().findOne({ _id: machine.machineId }))!.providerRef,
      passkey: 'fictitious-passkey',
    }

    manager.setNow(after)
    const response = await manager.app.fetch(request('/v1/stock/reclaim', 'POST', after, body))

    expect(response.status).toBe(409)
    expect(await response.json()).toEqual({ error: { code: 'payment_requires_review' } })
    expect(await cloudCheckouts().findOne({ _id: order._id })).toMatchObject({
      paymentReview: 'payment_after_keep_until',
      renewal: { review: true },
    })
    expect(notifications).toEqual([`notify:needs_person:${order._id}`])
    const pendingMachine = await preparedMachine()
    const { order: pendingOrder, renewal: pendingRenewal } = await paidOrder(
      pendingMachine.machineId,
    )
    const pendingAt = new Date(pendingRenewal.keepUntil!.getTime() + 1)
    const pendingManager = management(
      'owner',
      true,
      undefined,
      paymentProvider(pendingAt, notifications, 'pending'),
    )
    const pendingBody = {
      id: pendingMachine.machineId,
      reference: (await stockMachines().findOne({ _id: pendingMachine.machineId }))!.providerRef,
      passkey: 'fictitious-passkey',
    }

    const pendingReadAt = new Date(pendingAt.getTime() + 1_000)

    pendingManager.setNow(pendingReadAt)
    const pending = await pendingManager.app.fetch(
      request('/v1/stock/reclaim', 'POST', pendingReadAt, pendingBody),
    )

    expect(pending.status).toBe(409)
    expect(await pending.json()).toEqual({ error: { code: 'payment_requires_review' } })
    expect((await cloudCheckouts().findOne({ _id: pendingOrder._id }))?.paymentReview).toBe(
      'payment_after_keep_until',
    )
    expect(notifications).toEqual([
      `notify:needs_person:${order._id}`,
      `notify:needs_person:${pendingOrder._id}`,
    ])
  })

  test('the sale pass reviews and notifies a payment that arrives after reclaim', async () => {
    const machine = await preparedMachine()
    const { order, renewal } = await paidOrder(machine.machineId)
    const keepUntil = renewal.keepUntil!
    const reclaimAt = new Date(keepUntil.getTime() + 100)
    const manager = management()
    const body = {
      id: machine.machineId,
      reference: (await stockMachines().findOne({ _id: machine.machineId }))!.providerRef,
      passkey: 'fictitious-passkey',
    }

    manager.setNow(reclaimAt)
    const reclaimed = await manager.app.fetch(request('/v1/stock/reclaim', 'POST', reclaimAt, body))

    expect(reclaimed.status).toBe(200)
    const paymentAt = new Date(keepUntil.getTime() + 200)
    const notifications: string[] = []
    const provider = paymentProvider(paymentAt, notifications)
    const unused = async () => {
      throw new Error('unused provider operation')
    }
    const ports: SalePorts = {
      environment: 'test',
      verify: { stripe: () => null, autumn: () => null },
      offer: unused,
      preview: unused,
      attach: unused,
      find: provider.find,
      refund: unused,
      notifyOperator: provider.notifyOperator,
    }
    const readAt = new Date(paymentAt.getTime() + 100)

    await advancePendingCheckouts(ports, readAt)
    expect(await cloudCheckouts().findOne({ _id: order._id })).toMatchObject({
      phase: 'closed',
      paymentReview: 'payment_after_reclaim',
      renewal: { review: true },
    })
    expect(notifications.filter((event) => event.startsWith('notify:needs_person:'))).toEqual([
      `notify:needs_person:${order._id}`,
    ])
    await advancePendingCheckouts(ports, new Date(readAt.getTime() + 1))
    expect(notifications.filter((event) => event.startsWith('notify:needs_person:'))).toEqual([
      `notify:needs_person:${order._id}`,
    ])
  })

  test('a payment made in time but not yet applied keeps the computer held', async () => {
    const machine = await preparedMachine()
    const { order, renewal } = await paidOrder(machine.machineId)
    const readAt = new Date(renewal.keepUntil!.getTime() + 3_600_000)
    const base = paymentProvider(new Date(renewal.keepUntil!.getTime() - 1_000))
    const withInvoice = (payment: ProviderCheckout['payment']): RetainedPaymentPort => ({
      ...base,
      find: async (orderId) => {
        const found = await base.find(orderId)

        if (found === 'absent') return found
        const cycle = { ...found.cycle!, invoiceId: 'invoice-new' }

        return { ...found, payment, cycle, stripe: { ...found.stripe!, ...cycle } }
      },
    })
    const body = {
      id: machine.machineId,
      reference: (await stockMachines().findOne({ _id: machine.machineId }))!.providerRef,
      passkey: 'fictitious-passkey',
    }

    for (const payment of ['paid', 'pending'] as const) {
      const manager = management('owner', true, undefined, withInvoice(payment))

      manager.setNow(readAt)
      const response = await manager.app.fetch(request('/v1/stock/reclaim', 'POST', readAt, body))

      expect(response.status).toBe(409)
      expect(await response.json()).toEqual({ error: { code: 'payment_not_applied' } })
    }
    expect(await stockMachines().findOne({ _id: machine.machineId })).toMatchObject({
      orderId: order._id,
      generation: order.generation,
    })
    expect((await cloudCheckouts().findOne({ _id: order._id }))?.paymentReview).toBeUndefined()
  })

  test('a payment made in time but first seen after reclaim calls a person', async () => {
    const machine = await preparedMachine()
    const { order, renewal } = await paidOrder(machine.machineId)
    const after = new Date(renewal.keepUntil!.getTime() + 1_000)
    const notifications: string[] = []
    const paid = paymentProvider(new Date(renewal.keepUntil!.getTime() - 1_000), notifications)
    const reference = (await stockMachines().findOne({ _id: machine.machineId }))!.providerRef

    await reclaimStockMachine(
      { id: OPERATOR_ID, role: 'owner' },
      machine.machineId,
      reference,
      after,
      NO_SESSIONS,
      paymentProvider(START),
    )
    const ports = {
      notifyOperator: paid.notifyOperator,
      find: async (orderId: string) => {
        const found = await paid.find(orderId)

        return found === 'absent'
          ? found
          : { ...found, stripe: { ...found.stripe!, invoiceId: 'invoice-new' } }
      },
    } as SalePorts

    await advancePendingCheckouts(ports, after)
    expect((await cloudCheckouts().findOne({ _id: order._id }))?.paymentReview).toBe(
      'payment_after_reclaim',
    )
    expect(notifications).toContain(`notify:needs_person:${order._id}`)
  })

  test('the same computer can be reclaimed and wiped again after its second sale', async () => {
    const machine = await preparedMachine()
    const operator = { id: OPERATOR_ID, role: 'owner' as const }
    const reference = (await stockMachines().findOne({ _id: machine.machineId }))!.providerRef

    for (const wipe of ['wipe-first', 'wipe-second']) {
      const { renewal } = await paidOrder(machine.machineId)
      const after = new Date(renewal.keepUntil!.getTime() + 1_000)

      await reclaimStockMachine(
        operator,
        machine.machineId,
        reference,
        after,
        NO_SESSIONS,
        paymentProvider(START),
      )
      const held = await stockMachines().findOne({ _id: machine.machineId })

      await confirmReentryWipe(
        operator,
        machine.machineId,
        {
          machineId: machine.machineId,
          generation: held!.reentryGeneration!,
          method: 'wiped',
          reference: wipe,
        },
        async () => true,
        after,
      )
      const { code } = await issueEnrollment(machine.machineId, NOW)
      const enrolled = await redeemEnrollment({ code, publicKey: keyPair().publicKey }, NOW)

      await receiveSignal(
        {
          machineId: machine.machineId,
          generation: enrolled!.generation,
          healthy: true,
          size: SIZE,
        },
        NOW,
      )
      await setStockMachine(operator, machine.machineId, { verified: true }, NOW)
    }
    const ready = await stockMachines().findOne({ _id: machine.machineId })

    expect(ready?.verified).toBe(true)
    expect(ready?.reentryRequired).toBeUndefined()
  })

  test('viewer, missing proof, and an unwired verifier cannot reclaim', async () => {
    const machine = await preparedMachine()

    await paidOrder(machine.machineId)
    const machineRecord = await stockMachines().findOne({ _id: machine.machineId })
    const body = {
      id: machine.machineId,
      reference: machineRecord!.providerRef,
      passkey: 'fictitious-passkey',
    }
    const viewer = management('viewer')
    const viewerResponse = await viewer.app.fetch(request('/v1/stock/reclaim', 'POST', NOW, body))

    expect(viewerResponse.status).toBe(403)
    const owner = management()
    const wrongReference = await owner.app.fetch(
      request('/v1/stock/reclaim', 'POST', NOW, { ...body, reference: 'another-reference' }),
    )

    expect(wrongReference.status).toBe(400)
    expect(await wrongReference.json()).toEqual({ error: { code: 'reference_mismatch' } })
    const noProof = await owner.app.fetch(
      request('/v1/stock/reclaim', 'POST', NOW, { ...body, passkey: undefined }),
    )

    expect(noProof.status).toBe(400)
    expect(await stockMachines().findOne({ _id: machine.machineId })).toMatchObject({
      generation: machine.generation,
      orderId: (await stockOrders().findOne({ machineId: machine.machineId }))!._id,
    })
    const unwired = management('owner', false)
    const missingVerifier = await unwired.app.fetch(request('/v1/stock/reclaim', 'POST', NOW, body))

    expect(missingVerifier.status).toBe(404)
  })

  test('payment in review keeps a retained computer out of the reclaim list', async () => {
    const machine = await preparedMachine()
    const { order, renewal } = await paidOrder(machine.machineId)

    await cloudCheckouts().updateOne({ _id: order._id }, { $set: { 'renewal.review': true } })
    const manager = management()
    const after = new Date(renewal.keepUntil!.getTime() + 1_000)

    manager.setNow(after)
    const response = await manager.app.fetch(request('/v1/stock/reclaimable', 'GET', after))

    expect(response.status).toBe(200)
    expect(await response.json()).toMatchObject({ machines: [] })
    const reclaim = await manager.app.fetch(
      request('/v1/stock/reclaim', 'POST', after, {
        id: machine.machineId,
        reference: (await stockMachines().findOne({ _id: machine.machineId }))!.providerRef,
        passkey: 'fictitious-passkey',
      }),
    )

    expect(reclaim.status).toBe(409)
    expect((await stockMachines().findOne({ _id: machine.machineId }))?.orderId).toBe(order._id)
  })
})
