import { afterAll, beforeEach, describe, expect, test } from 'bun:test'
import { ObjectId } from 'mongodb'

import { agentDevices } from '@/lib/agent/devices/store'
import { closeDb, connectDb } from '@/lib/db'

import { cloudCheckouts } from '../cloud-checkout/store'
import { STOCK_OFFER, stockOrders } from '../cloud-stock/store'

import { customerDetails } from './customer-details'
import { cloudNotifyMe, removeCloudNotifyMe, requestCloudNotifyMe } from './notify-me'

import type { CheckoutRecord } from '../cloud-checkout/store'
import type { StockOrder } from '../cloud-stock/store'

const now = new Date('2099-06-01T12:00:00Z')

describe.skipIf(!process.env.TEST_MONGODB_URI)('details of a cloud purchase', () => {
  const teamId = new ObjectId().toHexString()
  const otherTeamId = new ObjectId().toHexString()
  const [buyer, admin, member] = ['buyer', 'admin', 'member'].map((who) => `${who}-${teamId}`) as [
    string,
    string,
    string,
  ]
  const purchaseId = `purchase-${teamId}`
  const quote = {
    offerId: STOCK_OFFER.id,
    version: 1,
    billingCountry: 'BR',
    currency: 'brl',
    amountMinor: 11,
    interval: 'year' as const,
    planId: 'test-plan',
    priceId: 'test-price',
    audience: 'business' as const,
    people: 4,
    units: 2,
  }
  const order = (unit: number): StockOrder => ({
    _id: unit === 1 ? purchaseId : `${purchaseId}-${String(unit)}`,
    purchaseId,
    unit,
    teamId,
    userId: buyer,
    quote,
    attemptKey: purchaseId,
    machineId: `machine-${teamId}-${String(unit)}`,
    generation: 1,
    status: 'linked',
    deviceId: `device-${teamId}-${String(unit)}`,
    createdAt: now,
  })
  const sale: CheckoutRecord = {
    _id: purchaseId,
    teamId,
    attemptKey: purchaseId,
    machineId: `machine-${teamId}-1`,
    generation: 1,
    quote,
    phase: 'linked',
    checkedAt: now,
    createdAt: now,
  }
  const details = (userId: string, isAdministrator: boolean) =>
    customerDetails({ teamId, userId, isAdministrator })
  const clean = () =>
    Promise.all([
      stockOrders().deleteMany({ teamId }),
      cloudCheckouts().deleteMany({ teamId }),
      agentDevices().deleteMany({ 'box.teamId': teamId }),
      cloudNotifyMe().deleteMany({ userId: { $in: [buyer, admin, member] } }),
    ])

  beforeEach(async () => {
    await connectDb()
    await clean()
  })

  afterAll(async () => {
    await clean()
    await closeDb()
  })

  test('the amount is for administrators, and a computer only for who may open it', async () => {
    await stockOrders().insertMany([order(1), order(2)])
    await cloudCheckouts().insertOne(sale)
    await agentDevices().insertMany(
      [1, 2].map((unit) => ({
        userId: buyer,
        deviceId: `device-${teamId}-${String(unit)}`,
        label: 'Cloud computer',
        platform: 'linux',
        allowLocalExec: true,
        box: { provider: 'stock' as const, teamId, createdBy: buyer },
        ...(unit === 2
          ? { access: [{ teamId, everyone: false, userIds: [member], managerIds: [] }] }
          : {}),
        createdAt: now,
        updatedAt: now,
      })),
    )
    const plan = {
      audience: 'business' as const,
      people: 4,
      interval: 'year' as const,
      units: 2,
    }
    const priced = { ...plan, currency: 'BRL', amountMinor: 11 }
    const first = { deviceId: `device-${teamId}-1` }
    const second = { deviceId: `device-${teamId}-2` }

    expect(await details(buyer, true)).toEqual({ plan: priced, computers: [first, second] })
    expect(await details(admin, true)).toEqual({ plan: priced })
    expect(await details(member, false)).toEqual({ plan, computers: [second] })
  })

  test('a refund is told to administrators while it is asked for and after it is done', async () => {
    await cloudCheckouts().insertOne({ ...sale, phase: 'released', refundRequestedAt: now })
    expect(await details(admin, true)).toEqual({
      refund: { status: 'requested', at: now.toISOString() },
    })
    const refundedAt = new Date(now.getTime() + 1_000)

    await cloudCheckouts().updateOne({ _id: purchaseId }, { $set: { refundedAt } })
    expect(await details(admin, true)).toEqual({
      refund: { status: 'refunded', at: refundedAt.toISOString() },
    })
    expect(await details(member, false)).toEqual({})
    await cloudCheckouts().insertOne({
      ...sale,
      _id: `${purchaseId}-next`,
      attemptKey: 'next',
      createdAt: refundedAt,
    })
    expect(await details(admin, true)).toEqual({})
  })

  test('a pending refund stays in sight after a newer purchase', async () => {
    await cloudCheckouts().insertMany([
      { ...sale, phase: 'released', refundRequestedAt: now },
      {
        ...sale,
        _id: `${purchaseId}-next`,
        attemptKey: 'next',
        phase: 'released',
        createdAt: new Date(now.getTime() + 1_000),
      },
    ])
    expect(await details(admin, true)).toEqual({
      refund: { status: 'requested', at: now.toISOString() },
    })
  })

  test('"notify me" is read back for the person and team that asked, until the e-mail', async () => {
    await requestCloudNotifyMe(teamId, admin, now)
    expect(await details(admin, true)).toEqual({ notifyMe: true })
    expect(await details(buyer, true)).toEqual({})
    expect(
      await customerDetails({ teamId: otherTeamId, userId: admin, isAdministrator: true }),
    ).toEqual({})
    await cloudNotifyMe().updateOne({ userId: admin }, { $set: { notifiedAt: now } })
    expect(await details(admin, true)).toEqual({})
    await requestCloudNotifyMe(teamId, admin, now)
    await removeCloudNotifyMe(admin)
    expect(await details(admin, true)).toEqual({})
  })
})
