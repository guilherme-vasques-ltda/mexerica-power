import { createHash } from 'node:crypto'

/** What the panel names a payment by. */
export const paymentIdOf = (invoiceId: string) =>
  createHash('sha256').update(invoiceId).digest('hex')
