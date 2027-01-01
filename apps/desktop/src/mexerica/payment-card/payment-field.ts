// A payment as the server read it from the request that leaves. A server without it sends none, and
// the common card stays.
const NOTICES = ['again', 'repeated', 'changed'] as const

/** An absent field is one the request does not say. */
export type Payment = {
  /** In digits, such as `1250.5`; the request's own text when `asWritten`. */
  amount?: string
  asWritten?: true
  /** The service may count in cents, and the request does not say so. */
  cents?: true
  currency?: string
  to?: string
  /** A name written beside where the money goes, which is not what the money follows. */
  toName?: string
  account?: string
  service?: string
  tool?: string
  reason?: string
  more?: [name: string, value: string][]
  /** All of it as JSON, where the request itself does not reach the app. */
  sent?: string
  notice?: (typeof NOTICES)[number]
}

const TEXTS = [
  'amount',
  'currency',
  'to',
  'toName',
  'account',
  'service',
  'tool',
  'reason',
  'sent',
] as const

const isPair = (value: unknown): value is [string, string] =>
  Array.isArray(value) && value.length === 2 && value.every((text) => typeof text === 'string')

/** The optional field as the screens carry it; nothing when it is absent or cannot be read whole. */
export function paymentField(value: unknown): { payment?: Payment } {
  if (!value || typeof value !== 'object' || Array.isArray(value)) return {}
  const given = value as Record<string, unknown>
  const { more, notice } = given

  if (TEXTS.some((name) => given[name] !== undefined && typeof given[name] !== 'string')) return {}
  if (more !== undefined && !(Array.isArray(more) && more.every(isPair))) return {}

  return {
    payment: {
      ...Object.fromEntries(TEXTS.flatMap((name) => (given[name] ? [[name, given[name]]] : []))),
      ...(given.asWritten === true && { asWritten: true }),
      ...(given.cents === true && { cents: true }),
      ...(more && { more }),
      ...(NOTICES.some((one) => one === notice) && { notice: notice as Payment['notice'] }),
    },
  }
}

/** The payment of a card the server itself asked with, which its step keeps once it is answered. */
export const heldPayment = ({ toolName, input }: { toolName: string; input?: unknown }) =>
  toolName === 'confirm_again'
    ? paymentField((input as { payment?: unknown } | null | undefined)?.payment).payment
    : undefined
