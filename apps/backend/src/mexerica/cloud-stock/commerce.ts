// What the sale side tells the stock. The buyer's quote is frozen on the order when it reserves;
// later, one reading of payment and plan together is checked against it before a machine is
// handed over. No service is behind either yet.

import type { StockOrder } from './store'
import type { PlanAudience } from '../plans'

/** What the provider knows a purchase by, whichever of its computers is asked about. */
export const purchaseIdOf = (order: Pick<StockOrder, '_id' | 'purchaseId'>) =>
  order.purchaseId ?? order._id

export type StockQuote = {
  offerId: string
  version: number
  billingCountry: string
  currency: string
  amountMinor: number
  /** Server-selected computers in this checkout. Missing only on older saved quotes. */
  units?: number
  audience?: PlanAudience
  people?: number
  interval: 'month' | 'year'
  planId: string
  priceId: string
}

export type CommercialReading = {
  paid: boolean
  granted: boolean
  /** What was actually sold, and the paid period, start included and end not. */
  quote: StockQuote
  periodStart: Date
  periodEnd: Date
}

/** Null while the sale side cannot say. */
export type ReadCommerce = (order: StockOrder) => Promise<CommercialReading | null>

const QUOTE_FIELDS = [
  'offerId',
  'version',
  'billingCountry',
  'currency',
  'amountMinor',
  'units',
  'audience',
  'people',
  'interval',
  'planId',
  'priceId',
] as const satisfies readonly (keyof StockQuote)[]

export const sameQuote = (left: StockQuote, right: StockQuote) =>
  QUOTE_FIELDS.every((field) =>
    field === 'units' ? (left.units ?? 1) === (right.units ?? 1) : left[field] === right[field],
  )

/** Only a paid, granted, current reading of exactly what was reserved. */
export const covers = (reading: CommercialReading | null, quote: StockQuote, now: Date) =>
  reading !== null &&
  reading.paid &&
  reading.granted &&
  reading.periodStart <= now &&
  now < reading.periodEnd &&
  sameQuote(reading.quote, quote)
