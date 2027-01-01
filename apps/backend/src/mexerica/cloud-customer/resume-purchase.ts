import { AppError } from '@/lib/errors'
import type { Filter } from 'mongodb'

import { prepareCloudResumeCheckout } from '../cloud-commerce/checkout'
import { cloudCheckouts } from '../cloud-checkout/store'
import type { CheckoutRecord } from '../cloud-checkout/store'
import { ordersInPurchase, purchaseIdOf, teamOrder } from '../cloud-stock/orders'

import { customerPurchaseView } from './purchase-read'
import { cloudReturnTarget } from './return-target'

import type { CustomerReadSettings } from './read'
import type { CloudResumeRequest } from './customer-input'

/** Longer than a provider call may take. */
const OPENING_MS = 60_000

const unavailable = () =>
  new AppError(409, 'resume_closed', 'This purchase can no longer be resumed')

export async function resumeCloudPurchase(
  args: { teamId: string; userId: string; request: CloudResumeRequest },
  settings: CustomerReadSettings,
) {
  if (!settings.salePorts) throw new AppError(503, 'sale_unavailable', 'Sale is unavailable')
  const now = settings.now?.() ?? new Date()
  const order = await teamOrder(args.teamId)

  if (!order || order.status !== 'linked' || order.userId !== args.userId)
    throw new AppError(404, 'not_found', 'Not found')
  const purchaseId = purchaseIdOf(order)
  const sale = await cloudCheckouts().findOne({ _id: purchaseId, teamId: args.teamId })
  const keepUntil = sale?.renewal?.keepUntil

  if (
    !sale ||
    sale.phase !== 'linked' ||
    sale.reclaiming ||
    sale.renewal?.status !== 'retained' ||
    !keepUntil ||
    keepUntil <= now
  )
    throw unavailable()
  if (sale.paymentReview || sale.manualReview || sale.review)
    throw new AppError(409, 'needs_support', 'This purchase needs support before it can resume')

  const target = cloudReturnTarget(args.request.returnTo, args.teamId)

  if (!target) throw new AppError(400, 'invalid_return_target', 'Unsupported return target')
  const previous = sale.resumeAttempt
  const sessionExpiresAt = sale.session?.expiresAt
  const hasLiveSession = !!sessionExpiresAt && sessionExpiresAt > now

  if (previous?.attemptKey === args.request.attemptKey) {
    if (
      previous.keepUntil.getTime() !== keepUntil.getTime() ||
      sale.returnTo !== target.name ||
      sale.returnUrl !== target.url
    )
      throw new AppError(409, 'attempt_conflict', 'This resume attempt was already used')
    if (previous.status === 'open' && hasLiveSession) {
      const reopened = await cloudCheckouts().findOneAndUpdate(
        {
          _id: sale._id,
          teamId: args.teamId,
          phase: 'linked',
          reclaiming: { $exists: false },
          'renewal.status': 'retained',
          'renewal.keepUntil': keepUntil,
          'resumeAttempt.attemptKey': args.request.attemptKey,
          'resumeAttempt.status': 'open',
        },
        { $set: { 'resumeAttempt.requestedAt': now } },
        { returnDocument: 'after' },
      )

      if (!reopened) throw unavailable()

      return customerPurchaseView({
        teamId: args.teamId,
        userId: args.userId,
        isAdministrator: true,
        now,
        connected: settings.connected,
      })
    }
    if (previous.status === 'open' && !hasLiveSession)
      throw new AppError(409, 'attempt_expired', 'Start a new resume attempt')
  } else if (previous && previous.status !== 'complete' && hasLiveSession) {
    throw new AppError(409, 'resume_in_progress', 'A resume payment is already open')
  }

  if (
    previous?.status === 'pending' &&
    previous.attemptKey !== args.request.attemptKey &&
    now.getTime() - previous.requestedAt.getTime() < OPENING_MS
  )
    throw new AppError(409, 'resume_in_progress', 'A resume payment is being opened')

  const ports = settings.salePorts
  const found = await ports.find(purchaseId)

  if (
    found !== 'absent' &&
    found.cycle?.invoiceId !== sale.renewal.cycle.invoiceId &&
    found.payment !== 'none'
  )
    throw new AppError(409, 'payment_confirming', 'A payment for this purchase is being confirmed')
  const [offer, preview, units] = await Promise.all([
    ports.offer(order),
    ports.preview(order),
    ordersInPurchase(purchaseId),
  ])

  if (units.some((unit) => unit.status !== 'linked')) throw unavailable()
  const intent = prepareCloudResumeCheckout(
    order,
    offer,
    preview,
    now,
    keepUntil,
    args.request.attemptKey,
    target.url,
  )

  if (!intent) throw new AppError(409, 'offer_unavailable', 'This offer is not available')
  const resumeAttempt = {
    attemptKey: args.request.attemptKey,
    keepUntil,
    requestedAt: now,
    status: 'pending' as const,
  }
  const filter: Filter<CheckoutRecord> = {
    _id: sale._id,
    teamId: args.teamId,
    phase: 'linked' as const,
    reclaiming: { $exists: false },
    paymentReview: { $exists: false },
    manualReview: { $exists: false },
    review: { $exists: false },
    'renewal.status': 'retained',
    'renewal.keepUntil': keepUntil,
    ...(previous?.attemptKey === args.request.attemptKey
      ? { 'resumeAttempt.attemptKey': args.request.attemptKey }
      : {
          $or: [
            { resumeAttempt: { $exists: false } },
            { 'resumeAttempt.status': 'complete' },
            {
              'resumeAttempt.status': 'open',
              'session.expiresAt': { $lte: now },
            },
            {
              'resumeAttempt.status': 'pending',
              'resumeAttempt.requestedAt': {
                $lte: new Date(now.getTime() - OPENING_MS),
              },
            },
          ],
        }),
  }
  const saved = await cloudCheckouts().findOneAndUpdate(
    filter,
    {
      $set: {
        resumeAttempt,
        returnTo: target.name,
        returnUrl: target.url,
      },
    },
    { returnDocument: 'after' },
  )

  if (!saved) {
    const current = await cloudCheckouts().findOne({ _id: sale._id, teamId: args.teamId })

    if (
      !current ||
      current.reclaiming ||
      current.resumeAttempt?.attemptKey !== args.request.attemptKey ||
      current.resumeAttempt.keepUntil.getTime() !== keepUntil.getTime()
    )
      throw unavailable()
  }

  await ports.attach(intent)
  const opened = await cloudCheckouts().updateOne(
    {
      _id: sale._id,
      teamId: args.teamId,
      'resumeAttempt.attemptKey': args.request.attemptKey,
      'resumeAttempt.status': 'pending',
      reclaiming: { $exists: false },
      'renewal.status': 'retained',
      'renewal.keepUntil': keepUntil,
    },
    { $set: { 'resumeAttempt.status': 'open' } },
  )

  if (!opened.matchedCount) throw unavailable()

  return customerPurchaseView({
    teamId: args.teamId,
    userId: args.userId,
    isAdministrator: true,
    now,
    connected: settings.connected,
  })
}
