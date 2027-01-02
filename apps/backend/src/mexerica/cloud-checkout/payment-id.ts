import { sha256Hex } from '@/mexerica/sha256-hex'

/** What the panel names a payment by. */
export const paymentIdOf = (invoiceId: string) => sha256Hex(invoiceId)
