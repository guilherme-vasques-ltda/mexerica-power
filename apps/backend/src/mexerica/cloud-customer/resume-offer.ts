import { resolveCustomerOffer } from './read'

import type { CheckoutRecord } from '../cloud-checkout/store'
import type { CustomerReadSettings } from './read'

/** Today's offer for what an ended purchase holds. Its computers are its own, so stock is not read. */
export function resolveResumeOffer(
  sale: Pick<CheckoutRecord, 'teamId' | 'quote'>,
  settings: CustomerReadSettings,
) {
  const { audience = 'personal', people = 1, interval } = sale.quote

  // Seats in use are checked when somebody joins; here they must not keep the files out of reach.
  return resolveCustomerOffer(
    { teamId: sale.teamId, canPurchase: true, seatsUsed: 0 },
    settings,
    interval,
    { audience, people },
    false,
  )
}
