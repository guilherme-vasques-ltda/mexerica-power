import { randomUUID } from 'node:crypto'

import { AppError } from '@/lib/errors'
import { logEvent } from '@/lib/observability'

import { cloudCheckouts } from '../cloud-checkout/store'
import { resolveCloudOffer } from '../cloud-commerce/offer'
import { purchaseIdOf } from '../cloud-stock/commerce'

import { verifyServiceEvent } from './event-signature'
import { ServiceError } from './service-client'

import type { AttachIntent, SalePorts } from '../cloud-checkout/ports'
import type { CheckoutSession } from '../cloud-checkout/store'
import type { StockQuote } from '../cloud-stock/commerce'
import type { StockOrder } from '../cloud-stock/store'
import type { PlanSelection } from '../plans'
import type { ServiceCall } from './service-client'

/** Management shows a customer without the balance rather than wait for it. */
const CREDIT_BALANCE_MS = 5_000

/** What a person is told when the service refuses to open a page. */
const PAGE_REFUSALS: Record<string, [code: string, message: string]> = {
  already_paid: ['payment_confirming', 'A payment for this purchase is being confirmed'],
  offer_changed: ['offer_unavailable', 'This offer is not available'],
  too_late: ['resume_closed', 'This purchase can no longer be resumed'],
}

function selectionOf({ quote: { audience, people } }: StockOrder): PlanSelection {
  if (!audience || !people) throw new Error('This purchase names no audience')

  return { audience, people }
}

/** What the page's session must match is saved with it, unless the attempt was replaced meanwhile. */
async function saveResumePage(orderId: string, attemptKey: string, session: CheckoutSession) {
  const saved = await cloudCheckouts().updateOne(
    { _id: orderId, 'resumeAttempt.attemptKey': attemptKey },
    { $set: { session } },
  )

  if (!saved.matchedCount)
    throw new AppError(409, 'resume_in_progress', 'Another attempt took this payment')
}

export function createServicePorts(
  call: ServiceCall,
  {
    eventSecret,
    unappliedReviewWaitMs,
    creditBalanceMs = CREDIT_BALANCE_MS,
    now = () => new Date(),
  }: {
    eventSecret: string
    unappliedReviewWaitMs?: number
    creditBalanceMs?: number
    now?: () => Date
  },
): SalePorts {
  async function offerOf({ audience, people }: PlanSelection) {
    const offer = await call('offer', { audience, people })

    if (!offer) throw new Error('offer_unavailable')

    return offer
  }

  async function attach(intent: AttachIntent, options?: { signal: AbortSignal }) {
    const { customerId, planId, currency, checkoutSessionParams } = intent.attach
    const orderId = checkoutSessionParams.clientReferenceId
    const openingId = randomUUID()

    try {
      const session = await call(
        'attach',
        {
          orderId,
          teamId: customerId,
          planId,
          currency,
          idempotencyKey: intent.idempotencyKey,
          openingId,
          ...(intent.returnUrl ? { returnUrl: intent.returnUrl } : {}),
          ...(intent.resume
            ? {
                resume: {
                  attemptKey: intent.resume.attemptKey,
                  payBefore: intent.resume.payBefore.getTime(),
                },
              }
            : {}),
        },
        options?.signal,
      )

      if (options?.signal.aborted) throw new ServiceError('attach', 'unavailable')
      if (intent.resume) await saveResumePage(orderId, intent.resume.attemptKey, session)
    } catch (error) {
      const refusal = error instanceof ServiceError && PAGE_REFUSALS[error.code]

      if (refusal) throw new AppError(409, ...refusal)
      // Nobody here knows this page, so it must not take a payment.
      await call('close', { orderId, openingId }).catch(() => undefined)
      throw error
    }
  }

  const list = async (operation: 'payments' | 'allPayments', input: Record<string, unknown>) => {
    try {
      return await call(operation, input)
    } catch (error) {
      if (error instanceof ServiceError && error.code === 'invalid_cursor')
        throw new Error('Invalid billing cursor', { cause: error })
      throw error
    }
  }

  return {
    environment: 'test',
    verify: {
      stripe: (body, signature) => verifyServiceEvent(eventSecret, body, signature, now()),
      // The service reads the plan itself: nothing arrives from there.
      autumn: () => null,
    },
    offer: (order) => offerOf(selectionOf(order)),
    preview: async (order) => {
      const answer = await call('preview', {
        orderId: purchaseIdOf(order),
        teamId: order.teamId,
        reservedAt: order.createdAt.getTime(),
        quote: order.quote,
      })

      return {
        ...answer,
        orderId: order._id,
        teamId: order.teamId,
        generation: order.generation,
      }
    },
    attach,
    find: (orderId) => call('find', { orderId }),
    payments: (orderId, cursor) => list('payments', { orderId, ...(cursor ? { cursor } : {}) }),
    payment: (orderId, paymentId) => call('payment', { orderId, paymentId }),
    allPayments: ({ group, cursor }) =>
      list('allPayments', { ...(group ? { group } : {}), ...(cursor ? { cursor } : {}) }),
    offers: () => call('offers', {}),
    creditBalance: (teamId) =>
      call('creditBalance', { teamId }, AbortSignal.timeout(creditBalanceMs)),
    ...(unappliedReviewWaitMs === undefined ? {} : { unappliedReviewWaitMs }),
    refund: (orderId, idempotencyKey, invoiceId) =>
      call('refund', { orderId, idempotencyKey, ...(invoiceId ? { invoiceId } : {}) }).catch(
        (error: unknown) => {
          if (error instanceof ServiceError && error.code === 'refund_failed') return 'refused'
          throw error
        },
      ),
    failedRefunds: (orderId) => call('failedRefunds', { orderId }),
    previewPlanChange: async (order, selection) => {
      const resolved = resolveCloudOffer(
        await offerOf(selection),
        { billingCountry: order.quote.billingCountry, lockedCurrency: order.quote.currency },
        true,
        selection.interval,
      )

      if (!('quote' in resolved)) throw new Error('offer_unavailable')
      try {
        return await call('previewPlanChange', {
          orderId: purchaseIdOf(order),
          quote: resolved.quote,
        })
      } catch (error) {
        if (error instanceof ServiceError && error.code.startsWith('offer_'))
          throw new Error('offer_unavailable', { cause: error })
        throw error
      }
    },
    changePlan: (
      orderId,
      quote: StockQuote,
      effectiveAt: Date,
      amountMinor: number,
      idempotencyKey: string,
    ) =>
      call('changePlan', {
        orderId,
        quote,
        effectiveAt: effectiveAt.getTime(),
        amountMinor,
        idempotencyKey,
      }),
    cancel: (orderId, when, idempotencyKey) => call('cancel', { orderId, when, idempotencyKey }),
    undoCancel: (orderId, idempotencyKey) => call('undoCancel', { orderId, idempotencyKey }),
    suspend: (orderId, idempotencyKey) => call('suspend', { orderId, idempotencyKey }),
    resume: (orderId, idempotencyKey) => call('resume', { orderId, idempotencyKey }),
    refundPayment: (orderId, paymentId, amountMinor, idempotencyKey) =>
      call('refundPayment', { orderId, paymentId, amountMinor, idempotencyKey }),
    grantCredits: (teamId, orderId, credits, idempotencyKey) =>
      call('grantCredits', { teamId, orderId, credits, idempotencyKey }),
    notifyOperator: async (kind, orderId) =>
      logEvent('warn', 'mexerica.cloud_sale.operator_notice', { kind, orderId }),
  }
}
