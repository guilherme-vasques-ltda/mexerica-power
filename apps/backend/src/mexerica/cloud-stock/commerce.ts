// What the sale side tells the stock. The buyer's quote is frozen on the order when it reserves;
// later, one reading of payment and plan together is checked against it before a machine is
// handed over. No service is behind either yet.

import type { StockOrder } from './store'

export type StockQuote = {
  offerId: string
  version: number
  billingCountry: string
  currency: string
  amountMinor: number
  interval: 'month' | 'year'
  planId: string
  priceId: string
  /** How long the buyer commits for, in months. */
  termMonths: number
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
  'interval',
  'planId',
  'priceId',
  'termMonths',
] as const satisfies readonly (keyof StockQuote)[]

/** Only a paid, granted, current reading of exactly what was reserved. */
export const covers = (reading: CommercialReading | null, quote: StockQuote, now: Date) =>
  reading !== null &&
  reading.paid &&
  reading.granted &&
  reading.periodStart <= now &&
  now < reading.periodEnd &&
  QUOTE_FIELDS.every((field) => reading.quote[field] === quote[field])
