import { describe, expect, test } from 'bun:test'

import { createSimulatorEventDelivery, verifySimulatorEvent } from './events'

import type { CheckoutRecord, SimulatedInvoice } from '../cloud-checkout/store'
import type { SalePorts } from '../cloud-checkout/ports'

const record = (): CheckoutRecord => {
  const invoices = ['invoice-old', 'invoice-new'].map((invoiceId) => ({
    cycle: { invoiceId },
    payment: 'pending',
    stripe: null,
    autumn: null,
    createdAt: new Date(0),
  })) as SimulatedInvoice[]

  return {
    _id: 'order',
    teamId: 'team',
    attemptKey: 'attempt',
    machineId: 'machine',
    generation: 1,
    quote: {} as CheckoutRecord['quote'],
    phase: 'open',
    checkedAt: new Date(0),
    createdAt: new Date(0),
    simulated: {
      session: {
        checkoutId: 'checkout',
        url: 'https://example.test/checkout',
        stripeCustomerId: 'customer',
        openedAt: new Date(0),
        expiresAt: new Date(60_000),
      },
      state: 'open',
      invoices,
      attachKeys: [],
      refundKeys: [],
    },
  } as CheckoutRecord
}

describe('simulator signed event delivery', () => {
  test('verifies events delivered twice with the same signature and id', async () => {
    const received: { id: string; invoiceId: string }[] = []
    const deliver = createSimulatorEventDelivery(
      {} as SalePorts,
      () => new Date(0),
      async (_provider, rawBody, signature) => {
        const event = verifySimulatorEvent(rawBody, signature)

        expect(event).not.toBeNull()
        if (event) received.push({ id: event.id, invoiceId: event.invoiceId! })
      },
    )

    await deliver(record(), 'twice')

    expect(received).toHaveLength(2)
    expect(received[0]).toEqual(received[1])
  })

  test('delivers signed renewal events out of order on request', async () => {
    const received: string[] = []
    const deliver = createSimulatorEventDelivery(
      {} as SalePorts,
      () => new Date(0),
      async (_provider, rawBody, signature) => {
        const event = verifySimulatorEvent(rawBody, signature)

        expect(event).not.toBeNull()
        if (event?.invoiceId) received.push(event.invoiceId)
      },
    )

    await deliver(record(), 'out_of_order')

    expect(received).toEqual(['invoice-new', 'invoice-old'])
  })
})
