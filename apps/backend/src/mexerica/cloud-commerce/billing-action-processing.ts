import { withTransaction } from '@/lib/db'
import { logError } from '@/lib/observability'

import {
  appendCloudHistory,
  ensureCloudHistoryIndexes,
  paymentQuoteOf,
} from '../cloud-history/store'
import {
  cloudBillingActions,
  cloudCheckouts,
  ensureBillingActionIndexes,
} from '../cloud-checkout/store'
import { answeredBy } from '../cloud-checkout/refund-failed'
import { notifyOnce, queueOrderNotice } from '../cloud-checkout/operator-notices'
import { ACTION_UNANSWERED_MS } from '../cloud-checkout/timing'
import { stockOrders } from '../cloud-stock/store'

import { endsWhenRefused, historyKind, providerAction } from './billing-action-provider'
import { retainedRenewal } from './renewal-record'
import { isErased } from './billing-action-erasure'
import { releaseAddedUnits } from './billing-action-refused'
import { suspendComputers } from './billing-action-suspend'

import type {
  BillingActionCommand,
  CloudBillingAction,
  CheckoutRecord,
} from '../cloud-checkout/store'
import type { ProviderActionResult, SalePorts } from '../cloud-checkout/ports'

function actionQuote(command: BillingActionCommand) {
  return command.action === 'change_plan' ? command.quote : undefined
}

const undoneAfterEnd = ({ attemptKey }: CloudBillingAction) =>
  `needs_person:undone_after_end:${attemptKey}`

async function finishBillingAction(
  action: CloudBillingAction,
  providerResult: ProviderActionResult,
  now: Date,
  keepMs: number,
) {
  let endedMeanwhile = false

  await ensureCloudHistoryIndexes()
  await withTransaction(async (session) => {
    endedMeanwhile = false
    const current = await cloudBillingActions().findOne(
      { _id: action._id, status: 'pending' },
      { session },
    )

    if (!current) return
    const sale = await cloudCheckouts().findOne(
      { _id: action.purchaseId, teamId: action.teamId, billingActionId: action._id },
      { session },
    )

    if (!sale) return
    const command = action.command
    const quote = actionQuote(command)
    let renewal = sale.renewal
    const set: Record<string, unknown> = { lastBillingActionId: action._id }
    const unset: Record<string, ''> = { billingActionId: '' }

    if (command.action === 'change_plan' && providerResult.status === 'refused') {
      set.units = await releaseAddedUnits(sale, session)
      unset.expansionDeliveryPending = ''
    } else if (command.action === 'change_plan' && quote) {
      if (command.direction === 'down') set.scheduledChange = { actionId: action._id, quote }
      else {
        set.quote = quote
        if (renewal) {
          renewal = {
            ...renewal,
            allocation: { ...renewal.allocation, quote },
            allocations: renewal.allocations.map((allocation) => ({ ...allocation, quote })),
          }
          set.renewal = renewal
        }
        await stockOrders().updateMany(
          { $or: [{ purchaseId: sale._id }, { _id: sale._id }] },
          { $set: { quote } },
          { session },
        )
        unset.scheduledChange = ''
      }
    } else if (command.action === 'cancel' && command.when === 'period_end') {
      if (!renewal) throw new Error('Subscription renewal state is missing')
      // The period may have ended while the provider's answer was on its way.
      if (renewal.status !== 'retained') {
        renewal = { ...renewal, status: 'ending', revision: renewal.revision + 1, checkedAt: now }
        set.renewal = renewal
      }
      set.operatorCancellation = {
        actionId: action._id,
        priorStatus: action.priorStatus,
        when: 'period_end',
      }
    } else if (command.action === 'cancel' && command.when === 'now') {
      if (!renewal || !Number.isSafeInteger(keepMs) || keepMs <= 0)
        throw new Error('Subscription retention settings are unavailable')
      if (renewal.status !== 'retained') renewal = retainedRenewal(sale, now, keepMs)
      set.renewal = renewal
      set.operatorCancellation = {
        actionId: action._id,
        priorStatus: action.priorStatus,
        when: 'now',
      }
      await stockOrders().updateMany(
        { $or: [{ purchaseId: sale._id }, { _id: sale._id }], status: 'linked' },
        { $set: { 'access.suspendedAt': now } },
        { session },
      )
    } else if (command.action === 'undo_cancel') {
      // Past the period's end the files stay kept: the next paid invoice brings the computer back.
      if (renewal?.status === 'ending') {
        renewal = {
          ...renewal,
          status: sale.operatorCancellation?.priorStatus ?? 'active',
          revision: renewal.revision + 1,
          checkedAt: now,
        }
        set.renewal = renewal
      } else {
        endedMeanwhile = true
        await queueOrderNotice(sale._id, 'needs_person', undoneAfterEnd(action), now, session)
      }
      unset.operatorCancellation = ''
    } else if (command.action === 'resume') {
      await stockOrders().updateMany(
        { $or: [{ purchaseId: sale._id }, { _id: sale._id }], status: { $ne: 'closed' } },
        { $unset: { 'access.operatorSuspendedAt': '' } },
        { session },
      )
    }

    const refunded =
      command.action === 'refund' && providerResult.status === 'applied' && sale.failedRefunds
        ? answeredBy(command, sale.failedRefunds)
        : null

    if (refunded?.left.length) set.failedRefunds = refunded.left
    else if (refunded) unset.failedRefunds = ''
    const kept =
      command.action === 'refund' && command.full && providerResult.status === 'refused'
        ? { $pull: { operatorRefunds: command.paymentId } }
        : refunded?.settled.length
          ? { $addToSet: { settledRefunds: { $each: refunded.settled } } }
          : {}
    const updated = await cloudCheckouts().updateOne(
      { _id: sale._id, billingActionId: action._id },
      { $set: set, $unset: unset, ...kept },
      { session },
    )

    if (!updated.matchedCount) return
    const nowDone = await cloudBillingActions().updateOne(
      { _id: action._id, status: 'pending' },
      { $set: { status: 'done', completedAt: now, providerResult } },
      { session },
    )

    if (!nowDone.modifiedCount) throw new Error('Subscription action changed')
    if (providerResult.status === 'refused') return
    const historyQuote = quote ?? sale.quote

    await appendCloudHistory(
      {
        purchase: sale._id,
        team: sale.teamId,
        kind: historyKind(command),
        time: now,
        actor: 'operator',
        actorId: action.operatorId,
        idempotencyKey: `billing-action:${action.idempotencyKey}`,
        reason: action.reason,
        actionQuote: {
          version: historyQuote.version,
          currency: historyQuote.currency,
          amountMinor: historyQuote.amountMinor,
          ...(historyQuote.audience ? { audience: historyQuote.audience } : {}),
          ...(historyQuote.people ? { people: historyQuote.people } : {}),
          interval: historyQuote.interval,
          units: historyQuote.units ?? 1,
        },
        ...(command.action === 'cancel' && command.when === 'now' && renewal?.keepUntil
          ? { keepUntil: renewal.keepUntil }
          : {}),
        paymentQuote: paymentQuoteOf(historyQuote),
        ...(command.action === 'refund'
          ? { refund: { amountMinor: command.amountMinor, currency: command.currency } }
          : {}),
        ...(command.action === 'grant_credits' ? { credits: command.credits } : {}),
      },
      session,
    )
  })

  return { endedMeanwhile }
}

export async function processBillingAction(
  id: string,
  ports: SalePorts,
  now: Date,
  keepMs: number,
): Promise<'pending' | 'done'> {
  const action = await cloudBillingActions().findOne({ _id: id })

  if (!action || action.status === 'done') return 'done'
  let result: ProviderActionResult | undefined

  try {
    result = await providerAction(action, ports)
  } catch {
    result = undefined
  }
  if (
    !result ||
    result.status === 'pending' ||
    (result.status === 'refused' && !endsWhenRefused(action.command))
  ) {
    await cloudBillingActions().updateOne(
      { _id: action._id, status: 'pending' },
      { $set: { providerResult: { status: 'pending' } } },
    )
    if (now.getTime() - action.createdAt.getTime() >= ACTION_UNANSWERED_MS)
      await notifyOnce(
        action.purchaseId,
        'needs_person',
        ports,
        `needs_person:action_unanswered:${action.attemptKey}`,
        now,
      )

    return 'pending'
  }
  if (isErased(action)) {
    if (result.status === 'refused')
      await notifyOnce(
        action.purchaseId,
        'needs_person',
        ports,
        `needs_person:refund_refused:${action.attemptKey}`,
        now,
      )
    await cloudBillingActions().deleteOne({ _id: action._id })

    return 'done'
  }
  try {
    if (action.command.action === 'suspend') await suspendComputers(action, now)
    const { endedMeanwhile } = await finishBillingAction(action, result, now, keepMs)

    if (endedMeanwhile)
      await notifyOnce(action.purchaseId, 'needs_person', ports, undoneAfterEnd(action), now)
  } catch (error) {
    logError('mexerica.cloud_sale.billing_action_not_saved', error)

    return 'pending'
  }

  return (await cloudBillingActions().findOne({ _id: action._id }))?.status === 'done'
    ? 'done'
    : 'pending'
}

export async function advancePendingBillingActions(
  ports: SalePorts,
  now: Date,
  keepMs: number,
  limit = 100,
) {
  await ensureBillingActionIndexes()
  const pending = await cloudBillingActions()
    .find({ status: 'pending' }, { projection: { _id: 1 } })
    .sort({ createdAt: 1 })
    .limit(limit)
    .toArray()
  let completed = 0

  for (const { _id } of pending)
    if ((await processBillingAction(_id, ports, now, keepMs)) === 'done') completed += 1

  return { checked: pending.length, completed }
}
