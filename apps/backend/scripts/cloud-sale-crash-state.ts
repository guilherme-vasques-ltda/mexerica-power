import {
  cloudBillingActions,
  cloudCheckouts,
  cloudOperatorNotices,
} from '@/mexerica/cloud-checkout/store'
import { cloudHistory } from '@/mexerica/cloud-history/store'
import { sameQuote } from '@/mexerica/cloud-stock/commerce'
import { stockMachines, stockOrders } from '@/mexerica/cloud-stock/store'

export async function crashFixtureState(teamId: string) {
  const [sale, order, checkouts, orders, notices, action, history] = await Promise.all([
    cloudCheckouts().findOne({ teamId }),
    stockOrders().findOne({ teamId }),
    cloudCheckouts().countDocuments({ teamId }),
    stockOrders().countDocuments({ teamId }),
    cloudOperatorNotices().countDocuments(),
    cloudBillingActions().findOne({ teamId }),
    cloudHistory().find({ team: teamId, actor: 'operator' }).toArray(),
  ])
  const machine = order ? await stockMachines().findOne({ orderId: order._id }) : null

  return {
    phase: sale?.phase,
    attached: sale?.simulated?.attachKeys.length,
    invoices: sale?.simulated?.invoices.length,
    refunded: sale?.simulated?.refundKeys.length,
    review: sale?.review ?? sale?.manualReview ?? sale?.paymentReview ?? null,
    renewal: sale?.renewal?.status ?? null,
    pending: sale?.renewal?.pending.length ?? null,
    order: order?.status,
    suspended: Boolean(order?.access?.suspendedAt),
    held: Boolean(machine?.orderId),
    reentry: machine?.reentryRequired ?? false,
    checkouts,
    orders,
    notices,
    resume: sale?.resumeAttempt?.status ?? null,
    versions: [sale?.quote, order?.quote, sale?.renewal?.allocation.quote].map(
      (quote) => quote?.version ?? null,
    ),
    quoteConsistent: Boolean(
      sale &&
      order &&
      sale.renewal &&
      sameQuote(sale.quote, order.quote) &&
      sameQuote(sale.quote, sale.renewal.allocation.quote),
    ),
    actionStatus: action?.status ?? null,
    providerPlanChanges:
      sale?.simulated?.managementActions?.filter(({ kind }) => kind === 'change_plan').length ?? 0,
    providerCharges:
      sale?.simulated?.managementActions?.filter(
        ({ kind, result }) => kind === 'change_plan' && (result.amountMinor ?? 0) > 0,
      ).length ?? 0,
    actionHistoryCount: history.filter((entry) => entry.kind === 'plan_changed').length,
  }
}
