import { toast } from '../../components/ui/toast'
import { t } from '../../i18n'

import { hasComputer } from './here'

/** Whether files can be attached here; where they cannot, says where they can. */
export function attachHere(): boolean {
  if (hasComputer()) return true
  toast.info(t('To attach a file, use the Mexerica app.'))

  return false
}
