import { paidInvoice } from '../cloud-commerce/reading'

import { notifyOnce } from './operator-notices'
import { finishRefund } from './refund-finish'
import { holdRefundRequest, recordRefundRequest } from './refund-state'
import { ensureRefundRequest, recordLatePaymentRequest } from './refund-late'
import { cloudRefundRequests } from './store'

import type { CloudRefundRequest } from './store'
import type { ProviderCheckout, SalePorts } from './ports'

type RefundOutcome = 'requested' | 'refunded' | 'partial_delivery' | 'unavailable'

function refundedAndClosed(
  found: ProviderCheckout | 'absent',
  orderId: string,
  request: CloudRefundRequest,
) {
  if (
    found === 'absent' ||
    !found.stripe ||
    !found.autumn ||
    found.stripe.orderId !== orderId ||
    found.stripe.settlement !== 'refunded' ||
    found.stripe.subscriptionActive ||
    found.autumn.granted
  )
    return false

  return (
    (!request.stripeCustomerId || found.stripe.customerId === request.stripeCustomerId) &&
    (!request.subscriptionId || found.stripe.subscriptionId === request.subscriptionId) &&
    (!request.planId || found.autumn.planId === request.planId) &&
    (request.planVersion === undefined || found.autumn.version === request.planVersion)
  )
}

function canAskForRefund(found: ProviderCheckout | 'absent', orderId: string, now: Date) {
  return (
    found !== 'absent' &&
    found.stripe?.orderId === orderId &&
    found.stripe.settlement === 'paid' &&
    paidInvoice(found.stripe, now)
  )
}

async function closeConfirmedRefund(orderId: string, ports: SalePorts, now: Date) {
  const outcome = await finishRefund(orderId, now)

  if (outcome === 'refunded') await notifyOnce(orderId, 'refunded', ports, undefined, now)
  if (outcome === 'partial_delivery')
    await notifyOnce(orderId, 'needs_person', ports, 'needs_person:partial_delivery', now)

  return outcome === 'unchanged' ? 'requested' : outcome
}

async function holdForPerson(
  orderId: string,
  reason: 'disputed' | 'refund_incomplete',
  ports: SalePorts,
  now: Date,
) {
  if (await holdRefundRequest(orderId, reason))
    await notifyOnce(orderId, 'needs_person', ports, `needs_person:${reason}`, now)
}

/** Read the provider both before and after a request; a refund is complete only with closed access. */
export async function processRefundRequest(
  orderId: string,
  ports: SalePorts,
  now: Date,
): Promise<RefundOutcome> {
  const request = await cloudRefundRequests().findOneAndUpdate(
    { _id: orderId },
    { $set: { checkedAt: now } },
  )

  if (!request) return 'unavailable'
  const before = await ports.find(orderId)

  if (refundedAndClosed(before, orderId, request)) return closeConfirmedRefund(orderId, ports, now)
  if (before === 'absent') return 'requested'
  if (before.stripe?.settlement === 'disputed') {
    await holdForPerson(orderId, 'disputed', ports, now)

    return 'requested'
  }
  if (before.stripe?.settlement === 'refunded') {
    await holdForPerson(orderId, 'refund_incomplete', ports, now)

    return 'requested'
  }
  if (request.hold || !canAskForRefund(before, orderId, now)) return 'requested'

  const outcome = await ports.refund(orderId, `cloud:refund:${orderId}`)
  const after = await ports.find(orderId)

  if (refundedAndClosed(after, orderId, request)) return closeConfirmedRefund(orderId, ports, now)
  if (after !== 'absent' && after.stripe?.settlement === 'disputed')
    await holdForPerson(orderId, 'disputed', ports, now)
  else if (after !== 'absent' && after.stripe?.settlement === 'refunded')
    await holdForPerson(orderId, 'refund_incomplete', ports, now)

  return outcome === 'refunded' || outcome === 'pending' ? 'requested' : 'unavailable'
}

export async function requestAndProcessRefund(
  orderId: string,
  ports: SalePorts,
  now: Date,
  requestedAlready = false,
  subscriptionEnded = false,
): Promise<RefundOutcome> {
  const requested = requestedAlready
    ? await ensureRefundRequest(orderId, now)
    : await recordRefundRequest(orderId, now, subscriptionEnded)

  if (requested === 'unavailable') return requested
  if (requested === 'partial_delivery') {
    await notifyOnce(orderId, 'needs_person', ports, 'needs_person:partial_delivery', now)

    return requested
  }
  await notifyOnce(orderId, 'refund_requested', ports, undefined, now)

  return processRefundRequest(orderId, ports, now)
}

export async function requestLatePaymentRefund(
  orderId: string,
  ports: SalePorts,
  now: Date,
  found: ProviderCheckout,
): Promise<RefundOutcome> {
  if (
    found.payment !== 'paid' ||
    found.stripe?.orderId !== orderId ||
    found.stripe.settlement !== 'paid' ||
    !paidInvoice(found.stripe, now)
  )
    return 'unavailable'

  const requested = await recordLatePaymentRequest(orderId, now, found)

  if (requested !== 'requested') return requested
  await notifyOnce(orderId, 'refund_requested', ports, undefined, now)

  return processRefundRequest(orderId, ports, now)
}
