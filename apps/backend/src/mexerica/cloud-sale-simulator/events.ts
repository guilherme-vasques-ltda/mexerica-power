import { createHmac, randomBytes, randomUUID, timingSafeEqual } from 'node:crypto'

import { receiveSaleEvent } from '../cloud-checkout/events'

import type { SaleEvent, SalePorts } from '../cloud-checkout/ports'
import type { CheckoutRecord, SimulatedInvoice } from '../cloud-checkout/store'
import type { SimulatorDelivery } from './types'

const eventKey = randomBytes(32)
const eventFields = ['id', 'environment', 'orderId', 'invoiceId', 'teamId'] as const

type ReceiveSimulatorEvent = (
  source: Parameters<typeof receiveSaleEvent>[0],
  rawBody: string,
  signature: string,
  ports: SalePorts,
  now?: Date,
) => Promise<unknown>

export function verifySimulatorEvent(rawBody: string, signature: string): SaleEvent | null {
  try {
    const provided = Buffer.from(signature, 'hex')
    const expected = createHmac('sha256', eventKey).update(rawBody).digest()

    if (provided.length !== expected.length || !timingSafeEqual(provided, expected)) return null
    const parsed: unknown = JSON.parse(rawBody)

    if (!parsed || typeof parsed !== 'object' || Array.isArray(parsed)) return null
    const event = parsed as Record<string, unknown>

    if (
      Object.keys(event).some(
        (field) => !eventFields.includes(field as (typeof eventFields)[number]),
      ) ||
      typeof event.id !== 'string' ||
      event.environment !== 'test' ||
      !['orderId', 'invoiceId', 'teamId'].some((field) => typeof event[field] === 'string')
    )
      return null

    return event as SaleEvent
  } catch {
    return null
  }
}

function signedEvent(record: CheckoutRecord, invoice: SimulatedInvoice) {
  const event: SaleEvent = {
    id: randomUUID(),
    environment: 'test',
    orderId: record._id,
    invoiceId: invoice.cycle.invoiceId,
    teamId: record.teamId,
  }
  const rawBody = JSON.stringify(event)

  return {
    rawBody,
    signature: createHmac('sha256', eventKey).update(rawBody).digest('hex'),
  }
}

export function createSimulatorEventDelivery(
  ports: SalePorts,
  now: () => Date,
  receive: ReceiveSimulatorEvent = receiveSaleEvent,
) {
  return async (record: CheckoutRecord, delivery: SimulatorDelivery) => {
    const invoices = record.simulated?.invoices ?? []
    const selected =
      delivery === 'out_of_order' && invoices.length > 1
        ? [invoices.at(-1)!, ...invoices.slice(0, -1).reverse()]
        : [invoices.at(-1)!]

    for (const invoice of selected) {
      const signed = signedEvent(record, invoice)

      await receive('stripe', signed.rawBody, signed.signature, ports, now())
      if (delivery === 'twice')
        await receive('stripe', signed.rawBody, signed.signature, ports, now())
    }
  }
}
