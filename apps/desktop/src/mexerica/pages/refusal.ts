// Why a page could not be published or changed, by the server's code, in the app's language.
import { t } from '../../i18n/index.ts'

const changed = () => t('This page changed in the meantime. Check it and try again.')

const REFUSALS: Record<string, () => string> = {
  pages_conflict: changed,
  pages_idempotency_conflict: changed,
  pages_monthly_limit: () => t('You have used all your pages for this month.'),
  pages_size: () => t('This page is too large to publish'),
  pages_slow_down: () => t('Too many attempts; wait a few minutes'),
  pages_storage_limit: () => t('Your published pages have used all their space.'),
  pages_suspended: () => t('Publishing is suspended for your account.'),
  pages_unavailable: () => t('This page is no longer online.'),
  pages_unreachable: () => t('Published pages are not available right now. Try again.'),
}

export function pagesRefusal(code: string | undefined): string | undefined {
  return code && Object.hasOwn(REFUSALS, code) ? REFUSALS[code]!() : undefined
}
