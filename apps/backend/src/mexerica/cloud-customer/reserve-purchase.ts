import { AppError } from '@/lib/errors'

import { advanceCheckout } from '../cloud-checkout/reconcile'
import { reserveForCheckout } from '../cloud-checkout/reserve'
import { sameQuote } from '../cloud-stock/commerce'
import { stockOrders } from '../cloud-stock/store'

import computerNames from './computer-name.json'
import { matchesReviewed } from './customer-input'
import { customerPurchaseView } from './purchase-read'
import { cloudReturnTarget } from './return-target'
import { resolveCustomerOffer } from './read'

import type { CloudReserveRequest } from './customer-input'
import type { CustomerReadSettings } from './read'

const RESERVATION_TTL_MS = 30 * 60_000

export async function reserveCloudPurchase(
  args: {
    teamId: string
    userId: string
    seatsUsed: number
    request: CloudReserveRequest
    language: keyof typeof computerNames
  },
  settings: CustomerReadSettings,
) {
  if (!settings.salePorts) throw new AppError(503, 'sale_unavailable', 'Sale is unavailable')
  const now = settings.now?.() ?? new Date()
  const existingAttempt = await stockOrders().findOne({
    teamId: args.teamId,
    attemptKey: args.request.attemptKey,
    status: { $in: ['reserved', 'linked'] },
  })
  const resolved = await resolveCustomerOffer(
    { teamId: args.teamId, canPurchase: true, seatsUsed: args.seatsUsed },
    settings,
    args.request.interval,
    args.request,
    !existingAttempt,
  )

  if (!resolved.quote) {
    const reason = 'reason' in resolved.response ? resolved.response.reason : 'offer'

    throw new AppError(
      409,
      reason === 'stock' ? 'out_of_stock' : 'offer_unavailable',
      'This offer is not available',
    )
  }
  const quote = resolved.quote

  if (!matchesReviewed(args.request, quote))
    throw new AppError(409, 'quote_changed', 'Review the current offer before reserving')

  const target = cloudReturnTarget(args.request.returnTo, args.teamId)

  if (!target) throw new AppError(400, 'invalid_return_target', 'Unsupported return target')
  const order = await reserveForCheckout(
    {
      teamId: args.teamId,
      userId: args.userId,
      attemptKey: args.request.attemptKey,
      quote,
      expiresAt: new Date(now.getTime() + RESERVATION_TTL_MS),
      returnTo: target.name,
      returnUrl: target.url,
      computerName: computerNames[args.language],
    },
    now,
  )

  if (!sameQuote(order.quote, quote))
    throw new AppError(409, 'attempt_conflict', 'This attempt already reserved a different offer')
  await advanceCheckout(order._id, settings.salePorts, now)

  return customerPurchaseView({
    teamId: args.teamId,
    userId: args.userId,
    isAdministrator: true,
    now,
    connected: settings.connected,
  })
}
