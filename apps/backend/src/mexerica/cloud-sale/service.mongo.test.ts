import { randomUUID } from 'node:crypto'

import { afterAll, beforeAll, describe, expect, test } from 'bun:test'

import { closeDb, connectDb } from '@/lib/db'

import { cloudCheckouts } from '../cloud-checkout/store'

import { createSaleRenewalPasses } from './renewal'
import { createServicePorts } from './service-ports'

import type { AttachIntent } from '../cloud-checkout/ports'
import type { CheckoutRecord } from '../cloud-checkout/store'
import type { ServiceCall } from './service-client'

const teamId = `team-${randomUUID()}`
const START = new Date('2027-01-01T00:00:00Z')
const later = (minutes: number) => new Date(START.getTime() + minutes * 60_000)

const purchase = (more: Record<string, unknown> = {}) => {
  const _id = randomUUID()

  return {
    _id,
    teamId,
    attemptKey: _id,
    phase: 'linked',
    confirmedAt: START,
    checkedAt: START,
    createdAt: START,
    ...more,
  } as unknown as CheckoutRecord
}

describe.skipIf(!process.env.TEST_MONGODB_URI)('the sale behind the billing service', () => {
  beforeAll(connectDb)
  afterAll(async () => {
    await cloudCheckouts().deleteMany({ teamId })
    await closeDb()
  })

  test('every purchase gets its turn to renew and to deliver, even when some fail', async () => {
    const sales = Array.from({ length: 250 }, () =>
      purchase({ renewal: { revision: 1, checkedAt: START, pending: [{ id: 'asked' }] } }),
    )
    const passes = createSaleRenewalPasses(
      { graceMs: 1, keepMs: 1, read: () => Promise.reject(new Error('down')) },
      () => Promise.reject(new Error('down')),
      () => START,
    )

    await cloudCheckouts().insertMany(sales)
    for (let minute = 1; minute <= 4; minute += 1) {
      await passes.renewalPass(later(minute))
      await passes.deliveryPass(later(minute))
    }
    for (const turn of ['renewalTriedAt', 'deliveryTriedAt'])
      expect(await cloudCheckouts().countDocuments({ teamId, [turn]: { $gt: START } })).toBe(250)
  })

  test('a payment page opened for a replaced attempt is closed, not handed over', async () => {
    const sale = purchase({ resumeAttempt: { attemptKey: 'newer' } })
    const asked: string[] = []
    const call = (async (operation: string) => {
      asked.push(operation)

      return { checkoutId: 'page', url: 'https://pay.example.test/page' }
    }) as unknown as ServiceCall
    const ports = createServicePorts(call, { eventSecret: 's'.repeat(40) })
    const open = (attemptKey: string) =>
      ports.attach({
        idempotencyKey: attemptKey,
        attach: {
          customerId: teamId,
          planId: 'plan',
          currency: 'xxx',
          checkoutSessionParams: { clientReferenceId: sale._id },
        },
        resume: { attemptKey, payBefore: later(60) },
      } as unknown as AttachIntent)
    const saved = async () => (await cloudCheckouts().findOne({ _id: sale._id }))?.session

    await cloudCheckouts().insertOne(sale)
    const refusal = await Promise.resolve(open('older')).then(
      () => null,
      (error: unknown) => error,
    )

    expect(refusal).toMatchObject({ code: 'resume_in_progress' })
    expect(asked).toEqual(['attach', 'close'])
    expect(await saved()).toBeUndefined()
    await open('newer')
    expect(await saved()).toMatchObject({ checkoutId: 'page' })
  })
})
