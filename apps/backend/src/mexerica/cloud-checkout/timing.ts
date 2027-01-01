export const MACHINE_REPLACEMENT_DELAY_MS = 10 * 60_000
export const REFUND_AFTER_PAYMENT_MS = 60 * 60_000
export const SUBSCRIPTION_END_NOTICE_MS = 60 * 60_000
/** A management action the provider still has not answered: meanwhile nothing else can be done. */
export const ACTION_UNANSWERED_MS = 60 * 60_000
/** A payment made as its page closes may be confirmed a little later. */
export const PAGE_CLOSE_MARGIN_MS = 5 * 60_000
/** Longer than a provider call already on its way when the team was deleted may take. */
export const ACTION_IN_FLIGHT_MS = 10 * 60_000
export const SESSION_UNCONFIRMED_DELAY_MS = 10 * 60_000
