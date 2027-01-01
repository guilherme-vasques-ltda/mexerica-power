import { randomUUID } from 'node:crypto'

import { config } from '@/config'

import { resolveCloudOffer } from '../cloud-commerce/offer'
import { validateCloudRetentionReminders } from '../cloud-commerce/retention'
import { cloudCheckouts, ensureBillingActionIndexes } from '../cloud-checkout/store'
import { ensureCloudHistoryIndexes } from '../cloud-history/store'
import { simulatorPayments } from './payments'

import { createSimulatorActions } from './actions'
import { createSimulatorManagement } from './management'
import { createSimulatorEventDelivery, verifySimulatorEvent } from './events'
import { nextInvoice } from './invoice'
import {
  createSimulatorRenewal,
  createSimulatorRenewalPasses,
  deliverSimulatorRenewal,
} from './renewal'

import type { SalePorts } from '../cloud-checkout/ports'
import type { CloudSaleSimulator, SimulatorSettings } from './types'

export function createCloudSaleSimulator(settings: SimulatorSettings): CloudSaleSimulator {
  const remindBeforeMs = validateCloudRetentionReminders(settings.remindBeforeMs, settings.keepMs)
  const now = settings.now ?? (() => new Date())
  const publicBackendUrl = (
    settings.publicBackendUrl ??
    config.agent.publicBackendUrl ??
    `http://localhost:${String(config.port)}`
  ).replace(/\/$/, '')
  const management = createSimulatorManagement(settings, now)
  const ports: SalePorts = {
    ...management,
    environment: 'test',
    verify: { stripe: verifySimulatorEvent, autumn: verifySimulatorEvent },
    offer: async (order) => {
      const selection =
        order.quote.audience && order.quote.people
          ? { audience: order.quote.audience, people: order.quote.people }
          : undefined
      const context = await settings.offerContext(order.teamId, selection)

      if (!context || !context.enabledRegion || !context.compatibleAI)
        throw new Error('No simulated offer is available for this team')

      return context.offer
    },
    preview: async (order) => {
      const selection =
        order.quote.audience && order.quote.people
          ? { audience: order.quote.audience, people: order.quote.people }
          : undefined
      const context = await settings.offerContext(order.teamId, selection)

      if (!context || !context.enabledRegion || !context.compatibleAI)
        throw new Error('No simulated offer is available for this team')
      const result = resolveCloudOffer(context.offer, context.market, true, order.quote.interval)

      if (!('quote' in result)) throw new Error('The simulated offer is unavailable')

      return {
        orderId: order._id,
        teamId: order.teamId,
        generation: order.generation,
        expiryEnforced: true,
        market: context.market,
        quote: result.quote,
      }
    },
    attach: async (intent, options) => {
      const orderId = intent.attach.checkoutSessionParams.clientReferenceId
      const record = await cloudCheckouts().findOne({ _id: orderId })

      if (!record) throw new Error('Cannot simulate a checkout without its saved order')
      if (record.simulated?.attachKeys.includes(intent.idempotencyKey)) return
      const at = now()
      const checkoutId = randomUUID()
      const session = {
        checkoutId,
        url: `${publicBackendUrl}/cloud-sale-simulator/checkout/${checkoutId}`,
        stripeCustomerId:
          record.simulated?.session.stripeCustomerId ?? `sim-customer-${record.teamId}`,
        openedAt: at,
        expiresAt: new Date(
          Math.min(
            at.getTime() + settings.sessionTtlMs,
            intent.resume?.payBefore.getTime() ?? Number.POSITIVE_INFINITY,
          ),
        ),
        ...(intent.resume ? { resumeKey: intent.resume.attemptKey } : {}),
      }
      const simulated = {
        session,
        state: 'open' as const,
        invoices: [
          ...(record.simulated?.invoices ?? []),
          {
            ...nextInvoice(record, record.simulated, at, Boolean(intent.resume)),
            ...(intent.resume && record.resumeAttempt?.quote
              ? { quote: record.resumeAttempt.quote }
              : {}),
          },
        ],
        attachKeys: [...(record.simulated?.attachKeys ?? []), intent.idempotencyKey],
        refundKeys: record.simulated?.refundKeys ?? [],
      }

      if (options?.signal.aborted) throw new Error('The simulated page was closed')
      const changed = await cloudCheckouts().updateOne(
        {
          _id: orderId,
          'simulated.attachKeys': { $ne: intent.idempotencyKey },
          ...(intent.resume ? { 'resumeAttempt.attemptKey': intent.resume.attemptKey } : {}),
        },
        { $set: { simulated, session } },
      )

      if (!changed.modifiedCount) {
        const latest = await cloudCheckouts().findOne({ _id: orderId })

        if (!latest?.simulated?.attachKeys.includes(intent.idempotencyKey))
          throw new Error('Simulated checkout changed while attaching')
      }
    },
    find: async (orderId) => {
      const record = await cloudCheckouts().findOne({ _id: orderId })

      if (!record?.simulated) return 'absent'
      const latest = record.simulated.invoices.at(-1)

      if (!latest) return 'absent'

      return {
        ...record.simulated.session,
        state:
          record.simulated.state === 'open' &&
          latest.payment === 'none' &&
          record.simulated.session.expiresAt <= now()
            ? 'expired'
            : record.simulated.state,
        payment: latest.payment,
        cycle: latest.cycle,
        stripe: latest.stripe,
        autumn: latest.autumn,
      }
    },
    payments: simulatorPayments,
    unappliedReviewWaitMs: config.mexericaCloudSale.unappliedReviewWaitMs,
    refund: async (orderId, idempotencyKey) => {
      const record = await cloudCheckouts().findOne({ _id: orderId })
      const simulation = record?.simulated
      const latest = simulation?.invoices.at(-1)

      if (!record || !simulation || !latest?.stripe) return 'pending'
      if (latest.stripe.settlement === 'refunded' && !latest.stripe.subscriptionActive)
        return 'refunded'
      if (latest.stripe.settlement !== 'paid') return 'pending'
      const invoice = {
        ...latest,
        stripe: { ...latest.stripe, settlement: 'refunded' as const, subscriptionActive: false },
        autumn: latest.autumn ? { ...latest.autumn, granted: false } : null,
      }
      const changed = await cloudCheckouts().updateOne(
        {
          _id: orderId,
          'simulated.refundKeys': { $ne: idempotencyKey },
          'simulated.invoices.cycle.invoiceId': latest.cycle.invoiceId,
        },
        {
          $set: {
            'simulated.invoices.$[invoice]': invoice,
            'simulated.refundStatus': 'refunded',
          },
          $addToSet: { 'simulated.refundKeys': idempotencyKey },
        },
        { arrayFilters: [{ 'invoice.cycle.invoiceId': latest.cycle.invoiceId }] },
      )

      if (!changed.modifiedCount) {
        const current = await cloudCheckouts().findOne({ _id: orderId })
        const newest = current?.simulated?.invoices.at(-1)

        return newest?.stripe?.settlement === 'refunded' && !newest.stripe.subscriptionActive
          ? 'refunded'
          : 'pending'
      }

      return 'refunded'
    },
    notifyOperator: async () => undefined,
  }
  const renewal = createSimulatorRenewal(ports, settings)
  const deliverRenewal = (command: Parameters<typeof deliverSimulatorRenewal>[0]) =>
    deliverSimulatorRenewal(command, now, settings.sessions)
  const passes = createSimulatorRenewalPasses(renewal, deliverRenewal, now)
  const actions = createSimulatorActions(
    ports,
    createSimulatorEventDelivery(ports, now),
    now,
    settings,
  )

  return {
    ports,
    renewal,
    keepMs: settings.keepMs,
    remindBeforeMs,
    ensureIndexes: async () => {
      await Promise.all([
        ensureBillingActionIndexes(),
        cloudCheckouts().createIndex(
          { 'simulated.session.checkoutId': 1 },
          { unique: true, sparse: true },
        ),
        ensureCloudHistoryIndexes(),
      ])
    },
    ...actions,
    ...passes,
    deliverRenewal,
  }
}
