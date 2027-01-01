import { withTransaction } from '@/lib/db'
import { AppError } from '@/lib/errors'
import type { Filter } from 'mongodb'

import { prepareCloudResumeCheckout } from '../cloud-commerce/checkout'
import { attachInTime } from '../cloud-checkout/attach'
import { settledByHand } from '../cloud-checkout/retained-payment'
import { cloudCheckouts } from '../cloud-checkout/store'
import { claimLivingTeam } from '../cloud-checkout/team-deletion'
import type { CheckoutRecord } from '../cloud-checkout/store'
import { ordersInPurchase, purchaseIdOf, teamOrder } from '../cloud-stock/orders'

import { matchesReviewed } from './customer-input'
import { customerPurchaseView, resumePageOpen } from './purchase-read'
import { resolveResumeOffer } from './resume-offer'
import { cloudReturnTarget } from './return-target'

import type { CustomerReadSettings } from './read'
import type { CloudResumeRequest } from './customer-input'

/** Longer than a provider call may take. */
const OPENING_MS = 60_000

const unavailable = () =>
  new AppError(409, 'resume_closed', 'This purchase can no longer be resumed')

const needsSupport = () =>
  new AppError(409, 'needs_support', 'This purchase needs support before it can resume')

/** Paying would not open these computers: only the operator who suspended them can. */
const suspendedByOperator = async (purchaseId: string) =>
  (await ordersInPurchase(purchaseId)).some(
    (unit) => unit.status !== 'closed' && unit.access?.operatorSuspendedAt,
  )

export async function resumeCloudPurchase(
  args: { teamId: string; userId: string; request: CloudResumeRequest },
  settings: CustomerReadSettings,
) {
  if (!settings.salePorts) throw new AppError(503, 'sale_unavailable', 'Sale is unavailable')
  const now = settings.now?.() ?? new Date()
  const order = await teamOrder(args.teamId)

  if (!order || order.status !== 'linked') throw new AppError(404, 'not_found', 'Not found')
  const purchaseId = purchaseIdOf(order)
  const sale = await cloudCheckouts().findOne({ _id: purchaseId, teamId: args.teamId })
  const keepUntil = sale?.renewal?.keepUntil

  if (sale?.billingActionId)
    throw new AppError(409, 'busy', 'A subscription action is being applied')

  if (
    !sale ||
    sale.phase !== 'linked' ||
    sale.reclaiming ||
    sale.renewal?.status !== 'retained' ||
    !keepUntil ||
    keepUntil <= now
  )
    throw unavailable()
  if (sale.paymentReview || sale.manualReview || sale.review) throw needsSupport()

  if (await suspendedByOperator(purchaseId)) throw needsSupport()

  const target = cloudReturnTarget(args.request.returnTo, args.teamId)

  if (!target) throw new AppError(400, 'invalid_return_target', 'Unsupported return target')
  const previous = sale.resumeAttempt
  const pageOpen = resumePageOpen(sale, now)

  if (previous?.attemptKey === args.request.attemptKey) {
    if (
      previous.keepUntil.getTime() !== keepUntil.getTime() ||
      previous.userId !== args.userId ||
      !previous.quote ||
      !matchesReviewed(args.request, previous.quote) ||
      sale.returnTo !== target.name ||
      sale.returnUrl !== target.url
    )
      throw new AppError(409, 'attempt_conflict', 'This resume attempt was already used')
    if (previous.status === 'open' && pageOpen) {
      const reopened = await cloudCheckouts().findOneAndUpdate(
        {
          _id: sale._id,
          teamId: args.teamId,
          phase: 'linked',
          billingActionId: { $exists: false },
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
    if (previous.status === 'open' && !pageOpen)
      throw new AppError(409, 'attempt_expired', 'Start a new resume attempt')
  } else if (pageOpen) {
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
    !(found.stripe && settledByHand(sale, found.stripe)) &&
    found.payment !== 'none'
  )
    throw new AppError(409, 'payment_confirming', 'A payment for this purchase is being confirmed')
  const units = (await ordersInPurchase(purchaseId)).filter((unit) => unit.status !== 'closed')

  if (units.some((unit) => unit.status !== 'linked')) throw unavailable()
  const { quote } = await resolveResumeOffer(sale, settings)

  if (!quote) throw new AppError(409, 'offer_unavailable', 'This offer is not available')
  if ((quote.units ?? 1) !== units.length) throw needsSupport()
  if (!matchesReviewed(args.request, quote))
    throw new AppError(409, 'quote_changed', 'Review the current offer before resuming')
  const accepted = { ...order, quote }
  const [offer, preview] = await Promise.all([ports.offer(accepted), ports.preview(accepted)])
  const intent = prepareCloudResumeCheckout(
    accepted,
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
    userId: args.userId,
    quote,
  }
  const filter: Filter<CheckoutRecord> = {
    _id: sale._id,
    teamId: args.teamId,
    phase: 'linked' as const,
    billingActionId: { $exists: false },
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
  let saved: CheckoutRecord | null = null

  await withTransaction(async (session) => {
    if (!(await claimLivingTeam(args.teamId, session)))
      throw new AppError(404, 'not_found', 'Not found')

    saved = await cloudCheckouts().findOneAndUpdate(
      filter,
      {
        $set: {
          resumeAttempt,
          returnTo: target.name,
          returnUrl: target.url,
        },
      },
      { returnDocument: 'after', session },
    )
  })

  if (!saved) {
    const current = await cloudCheckouts().findOne({ _id: sale._id, teamId: args.teamId })

    if (
      !current ||
      current.reclaiming ||
      current.resumeAttempt?.keepUntil.getTime() !== keepUntil.getTime()
    )
      throw unavailable()
    if (current.billingActionId)
      throw new AppError(409, 'busy', 'A subscription action is being applied')
    if (
      current.resumeAttempt.attemptKey !== args.request.attemptKey ||
      current.resumeAttempt.userId !== args.userId
    )
      throw new AppError(409, 'resume_in_progress', 'A resume payment is being opened')
  }

  if (await suspendedByOperator(purchaseId)) {
    await cloudCheckouts().updateOne(
      {
        _id: sale._id,
        'resumeAttempt.attemptKey': args.request.attemptKey,
        'resumeAttempt.status': 'pending',
      },
      { $unset: { resumeAttempt: '' } },
    )
    throw needsSupport()
  }
  await attachInTime(ports, intent, settings.attachTimeoutMs)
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

  if (!opened.matchedCount)
    throw new AppError(409, 'resume_in_progress', 'Another attempt took this payment')

  return customerPurchaseView({
    teamId: args.teamId,
    userId: args.userId,
    isAdministrator: true,
    now,
    connected: settings.connected,
  })
}
