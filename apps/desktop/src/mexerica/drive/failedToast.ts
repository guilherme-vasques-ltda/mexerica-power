import { toast } from '../../components/ui/toast'
import { t } from '../../i18n'

import { itemErrorOf } from './items'

import type { Failure } from './failures'

/** Which items of several did not go, by name, and why the first one did not. */
export function toastFailed(failed: Failure[]) {
  const names = failed
    .slice(0, 3)
    .map((item) => item.name)
    .join(', ')
  const title =
    failed.length > 3 ? `${names} ${t('+{count} more', { count: failed.length - 3 })}` : names

  toast.apiError(title, failed[0].error, {
    fallback: itemErrorOf(failed[0].error) ?? t('Could not save the change. Try again.'),
  })
}
