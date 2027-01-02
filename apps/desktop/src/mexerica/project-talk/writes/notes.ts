// Why a file starts unticked, in the person's words. No note never means the file is safe.
import { t } from '../../../i18n'

export function warningNote(warnings: ('runs' | 'hidden')[], large: boolean) {
  if (warnings.includes('runs')) return t('Can run commands or change how tools behave')
  if (warnings.includes('hidden')) return t('Has characters that do not show')

  return large ? t('Large change: see all of it first') : undefined
}
