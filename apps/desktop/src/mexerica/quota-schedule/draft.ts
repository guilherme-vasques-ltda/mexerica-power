import { toast } from '../../components/ui/toast'
import { t } from '../../i18n'

export function confirmPlainScheduleText(text: string, hasExtras: boolean): boolean {
  if (!hasExtras && !text.startsWith('/') && text.length <= 60_000) return true
  toast.error(
    t('Could not schedule the message'),
    t('Text only. Uses the same account when its limit resets.'),
  )

  return false
}
