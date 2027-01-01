import { createHash } from 'node:crypto'

import { afterAll, beforeAll, describe, expect, test } from 'bun:test'
import { ObjectId } from 'mongodb'

import { closeDb, connectDb } from '@/lib/db'
import { teams, users } from '@/lib/identity/shared'

import { resolveCloudOffer } from '../cloud-commerce/offer'
import { cloudCheckouts } from '../cloud-checkout/store'
import { STOCK_OFFER } from '../cloud-stock/store'
import { TEST_SIMULATOR_OFFER } from '../cloud-sale-simulator/offer'

import { sendCloudRetentionEmails } from './retention-notices'

import type { CheckoutRecord } from '../cloud-checkout/store'
import type { ProviderCheckout } from '../cloud-checkout/ports'
import type { SendEmailInput } from '@/lib/email'

const enabled = Boolean(process.env.TEST_MONGODB_URI)
const now = new Date('2099-06-01T12:00:00.000Z')
const teamId = new ObjectId().toHexString()
const accountId = new ObjectId()
const userId = accountId.toHexString()
const checkoutId = new ObjectId().toHexString()
const market = { billingCountry: 'BR', lockedCurrency: null } as const
const offer = resolveCloudOffer(TEST_SIMULATOR_OFFER, market, true, 'month')

const quote = 'quote' in offer ? offer.quote : null

if (!quote) throw new Error('Expected the simulator offer')

describe.skipIf(!enabled)('cloud computer retention emails', () => {
  const emails: SendEmailInput[] = []
  const keepUntil = new Date(now.getTime() + 300_000)
  const person = createHash('sha256').update(userId).digest('hex').slice(0, 16)
  const allocation = {
    _id: checkoutId,
    teamId,
    userId,
    machineId: new ObjectId().toHexString(),
    generation: 1,
    quote,
    deviceId: 'fixture-device',
  }

  beforeAll(async () => {
    await connectDb()
    await teams().insertOne({
      _id: new ObjectId(teamId),
      ownerID: accountId,
      name: 'Fixture team',
      avatarUrl: '',
      contactEmails: [],
      members: [{ userId: accountId, role: 'ADMINISTRATOR', joinedAt: now }],
      createdAt: now,
      updatedAt: now,
    })
    await users().insertOne({
      _id: accountId,
      email: 'buyer@example.test',
      name: 'Test buyer',
      username: userId,
      avatarURL: '',
      language: 'en-US',
      createdAt: now,
      updatedAt: now,
    })
  })

  afterAll(async () => {
    await Promise.all([
      cloudCheckouts().deleteOne({ _id: checkoutId }),
      users().deleteOne({ _id: accountId }),
      teams().deleteOne({ _id: new ObjectId(teamId) }),
    ])
    await closeDb()
  })

  async function retainedSale(until = keepUntil) {
    await cloudCheckouts().insertOne({
      _id: checkoutId,
      teamId,
      attemptKey: 'fixture-attempt',
      machineId: allocation.machineId,
      generation: 1,
      quote,
      phase: 'linked',
      confirmedAt: now,
      checkedAt: now,
      createdAt: now,
      renewal: {
        allocation,
        allocations: [allocation],
        binding: 'fixture-binding',
        cycle: {
          subscriptionId: 'fixture-subscription',
          invoiceId: 'retained-invoice',
          periodStart: now,
          periodEnd: new Date(now.getTime() + 30 * 24 * 60 * 60_000),
        },
        stripeCustomerId: 'fixture-customer',
        graceUntil: now,
        status: 'retained',
        keepUntil: until,
        review: false,
        revision: 1,
        checkedAt: now,
        pending: [],
      },
    } as CheckoutRecord)
  }

  const oldPayment = {
    state: 'open',
    payment: 'paid',
    cycle: {
      subscriptionId: 'fixture-subscription',
      invoiceId: 'retained-invoice',
      periodStart: now,
      periodEnd: new Date(now.getTime() + 30 * 24 * 60 * 60_000),
    },
    stripe: {
      orderId: checkoutId,
      customerId: 'fixture-customer',
      invoiceId: 'retained-invoice',
      quote,
      amountPaidMinor: quote.amountMinor,
      paidAt: now,
      settlement: 'paid',
      subscriptionActive: false,
      subscriptionId: 'fixture-subscription',
      periodStart: now,
      periodEnd: new Date(now.getTime() + 30 * 24 * 60 * 60_000),
    },
    autumn: null,
  } as ProviderCheckout

  const sender = async (email: SendEmailInput) => {
    emails.push(email)
  }

  beforeAll(async () => {
    emails.length = 0
  })

  test('sends the start notice once and only the nearest overdue reminder', async () => {
    await retainedSale()
    const ports = { find: async () => oldPayment }

    await Promise.all([
      sendCloudRetentionEmails(ports, [60_000, 30_000, 10_000], 300_000, now, { send: sender }),
      sendCloudRetentionEmails(ports, [60_000, 30_000, 10_000], 300_000, now, { send: sender }),
    ])
    expect(emails).toHaveLength(1)
    expect(emails[0]?.subject).toBe('Your computer and files are being kept')

    const late = new Date(now.getTime() + 295_000)

    await sendCloudRetentionEmails(ports, [60_000, 30_000, 10_000], 300_000, late, { send: sender })
    await sendCloudRetentionEmails(ports, [60_000, 30_000, 10_000], 300_000, late, { send: sender })

    expect(emails).toHaveLength(2)
    expect(emails[1]?.subject).toBe('The computer retention period is ending')
    expect(emails[1]?.text).toContain('June 1, 2099')
    expect(emails[1]?.text).not.toContain('days')
    expect(
      await cloudCheckouts().findOne({ _id: checkoutId }, { projection: { retentionEmails: 1 } }),
    ).toMatchObject({
      retentionEmails: {
        [`k${String(keepUntil.getTime())}_before_60000_${person}`]: { skippedAt: late },
        [`k${String(keepUntil.getTime())}_before_30000_${person}`]: { skippedAt: late },
        [`k${String(keepUntil.getTime())}_before_10000_${person}`]: { status: 'sent' },
      },
    })
  })

  test('does not send retention mail after a later invoice is paid', async () => {
    await cloudCheckouts().deleteOne({ _id: checkoutId })
    await retainedSale()
    const paidLater = {
      ...oldPayment,
      cycle: { ...oldPayment.cycle!, invoiceId: 'resume-invoice' },
      stripe: {
        ...oldPayment.stripe!,
        invoiceId: 'resume-invoice',
        paidAt: now,
      },
    } as ProviderCheckout

    expect(
      await sendCloudRetentionEmails(
        { find: async () => paidLater },
        [60_000, 10_000],
        300_000,
        now,
        { send: sender },
      ),
    ).toMatchObject({ sent: 0 })
    expect(emails).toHaveLength(2)
  })

  test('a provider failure for one purchase does not silence the others', async () => {
    const failing = `${checkoutId}-failing`

    await cloudCheckouts().deleteOne({ _id: checkoutId })
    await retainedSale(new Date(keepUntil.getTime() + 1_000))
    const copy = (await cloudCheckouts().findOne({ _id: checkoutId }))!

    await cloudCheckouts().insertOne({
      ...copy,
      _id: failing,
      attemptKey: 'fixture-failing',
      renewal: { ...copy.renewal!, keepUntil },
    })
    emails.length = 0
    const result = await sendCloudRetentionEmails(
      {
        find: async (id) => {
          if (id === failing) throw new Error('provider unavailable')

          return oldPayment
        },
      },
      [60_000, 10_000],
      301_000,
      now,
      { send: sender },
    )

    await cloudCheckouts().deleteOne({ _id: failing })
    expect(result).toMatchObject({ sent: 1, failed: 1 })
    expect(emails).toHaveLength(1)
  })

  test('retention email HTML carries its language and automatic text direction', async () => {
    await cloudCheckouts().deleteOne({ _id: checkoutId })
    await users().updateOne({ _id: accountId }, { $set: { language: 'ur' } })
    await retainedSale()
    emails.length = 0

    await sendCloudRetentionEmails(
      { find: async () => oldPayment },
      [60_000, 10_000],
      300_000,
      now,
      { send: sender },
    )

    expect(emails).toHaveLength(1)
    expect(emails[0]?.html).toContain('<div dir="auto" lang="ur">')
  })
})
