import { isUnanswered } from '../../api/errors'
import { toast } from '../../components/ui/toast'
import { t } from '../../i18n'

/** Says why an answer to a proposal failed; when no reply came, it may have been recorded. */
export function proposalFailed(error: unknown) {
  if (isUnanswered(error))
    toast.error(t('Could not confirm your decision. Check the Control tower before trying again.'))
  else toast.apiError(t('Could not answer the proposal'), error)
}
