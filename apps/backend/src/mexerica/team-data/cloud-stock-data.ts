// The machine stock, its orders and their sale, for the registry. None travels in a team ZIP. A
// deleted team's order and checkout go; the machine it held stays held, so it is never offered again unchecked.
import {
  CLOUD_CHECKOUTS,
  CLOUD_BILLING_ACTIONS,
  CLOUD_OPERATOR_NOTICES,
  CLOUD_REFUND_REQUESTS,
  CLOUD_SALE_EVENTS,
  CLOUD_SUBSCRIPTION_ENDINGS,
  cloudCheckouts,
  cloudBillingActions,
} from '../cloud-checkout/store'
import { requestSubscriptionEndings } from '../cloud-checkout/subscription-end'
import { eraseBillingActions } from '../cloud-commerce/billing-action-erasure'
import { keepSimulatedRefunds } from '../cloud-sale-simulator/refund'
import { STOCK_MACHINES, STOCK_ORDERS, stockOrders } from '../cloud-stock/store'
import { CLOUD_NOTIFY_ME, cloudNotifyMe } from '../cloud-customer/notify-me'

import { sameTeam } from './sign-in-erasure'

import type { TeamDataEntry } from './types'

export const CLOUD_STOCK_TEAM_DATA: TeamDataEntry[] = [
  {
    collection: STOCK_MACHINES,
    holds: 'The operator’s prepared machines, their size and last report',
    exported: false,
    why: 'Belongs to the server’s operator, not to a team',
    keptBecause: 'A machine names no person and no team',
  },
  {
    collection: STOCK_ORDERS,
    holds: 'Which team ordered a computer, and who placed the order',
    exported: false,
    why: 'An order of this server',
    eraseTeam: (teamId) => stockOrders().deleteMany({ teamId: sameTeam(teamId) }),
    // On a delivered computer the id is its address, as in `agent_devices`: the team still uses it.
    eraseAccount: (userId) =>
      stockOrders().updateMany(
        { userId: sameTeam(userId), status: { $ne: 'linked' } },
        { $set: { userId: '' } },
      ),
  },
  {
    collection: CLOUD_NOTIFY_ME,
    holds: 'People who asked to hear when a cloud computer is available',
    exported: false,
    why: 'A private availability request, not shared team work',
    eraseTeam: (teamId) => cloudNotifyMe().deleteMany({ teamId: sameTeam(teamId) }),
    eraseAccount: (userId) => cloudNotifyMe().deleteMany({ userId: sameTeam(userId) }),
  },
  {
    collection: CLOUD_CHECKOUTS,
    holds: 'The checkout of a team’s computer order: quote, provider references and state',
    exported: false,
    why: 'An order of this server',
    eraseTeam: async (teamId) => {
      await requestSubscriptionEndings(sameTeam(teamId), new Date())
      await keepSimulatedRefunds(sameTeam(teamId))

      return cloudCheckouts().deleteMany({ teamId: sameTeam(teamId) })
    },
    eraseAccount: (userId) =>
      cloudCheckouts().updateMany(
        { 'resumeAttempt.userId': sameTeam(userId) },
        { $unset: { 'resumeAttempt.userId': '' } },
      ),
  },
  // After the purchases: with its purchase gone no action can start and be left behind.
  {
    collection: CLOUD_BILLING_ACTIONS,
    holds: 'Idempotent operator actions on a team subscription, and their provider status',
    exported: false,
    why: 'A subscription action must be retried with its original provider key; a refund under way loses its team, person and reason and stays until the provider answers',
    eraseTeam: (teamId) => eraseBillingActions(sameTeam(teamId)),
    eraseAccount: (userId) =>
      cloudBillingActions().updateMany(
        { operatorId: sameTeam(userId) },
        { $set: { operatorId: '' } },
      ),
  },
  {
    collection: CLOUD_REFUND_REQUESTS,
    holds: 'Provider references and times for computer refunds not yet confirmed complete',
    exported: false,
    why: 'A requested refund must finish even if its team is deleted',
    keptBecause:
      'Only the order ID, provider references and times remain until the refund and subscription are closed',
  },
  {
    collection: CLOUD_SUBSCRIPTION_ENDINGS,
    holds: 'Purchases whose subscription must still end because their team was deleted',
    exported: false,
    why: 'A subscription must end even after its team is erased',
    keptBecause: 'Only the purchase ID and times remain until the provider confirms the end',
  },
  {
    collection: CLOUD_OPERATOR_NOTICES,
    holds: 'Operator notice events and the last server stock-alert level',
    exported: false,
    why: 'These notices belong to the server operator, not to a team',
    keptBecause:
      'Order references contain no team or person and preserve notice retries and deduplication',
  },
  {
    collection: CLOUD_SALE_EVENTS,
    holds: 'Identifiers of payment and plan events already received, and their orders',
    exported: false,
    why: 'Belongs to the server’s operator, not to a team',
    keptBecause: 'An event record names no person and no team',
  },
]
