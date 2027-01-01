// What the server refuses about Linear, by code, in the app's language. A reason Linear itself gives
// for people (linear_refused) has none here, so it shows as it came.
import { t } from '../../i18n/index.ts'

const REFUSALS: Record<string, () => string> = {
  linear_failed: () => t('Try again in a moment.'),
  linear_rate_limited: () => t('Linear is busy right now. Try again in a moment.'),
  linear_reconnect: () => t('Linear stopped accepting this account. Connect it again.'),
  linear_own_account_required: () => t('To change issues, connect your own Linear account.'),
  linear_plan_limit: () => t('This goes past the limit of your Linear plan.'),
  linear_conflict: () => t('Something went wrong. Try again.'),
}

/** The sentence for a refusal about Linear; any other code has none. */
export function linearRefusal(code: string | undefined, message: string): string | undefined {
  // The same code also says that an account is gone; only the server's sentence tells them apart.
  if (code === 'linear_not_found' && message.startsWith('Linear issue not found'))
    return t('This Linear account can no longer see this issue.')

  return code && Object.hasOwn(REFUSALS, code) ? REFUSALS[code]!() : undefined
}
