import { parseAtlasError } from '../../api/errors'
import { toast } from '../../components/ui/toast'
import { t } from '../../i18n'

export function reportRefusal(error: unknown) {
  const title = t('Could not create the automation')
  const { code } = parseAtlasError(error)

  if (code === 'team_trigger_quota_exceeded')
    toast.error(
      title,
      t(
        'This team has reached its limit of active automations. Pause or delete one and try again.',
      ),
    )
  else if (code === 'invalid_target_session')
    toast.error(title, t('This conversation cannot be used. Choose another one.'))
  else if (code === 'automation_copy_stale' || code === 'automation_copy_unavailable')
    toast.error(title, t('Reopen the automation and check whether it can still be copied.'))
  else toast.apiError(title, error, { fallback: t('Check your connection and try again.') })
}
