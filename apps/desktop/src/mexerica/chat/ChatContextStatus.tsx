// Modified by Guilherme Vasques Ltda for Mexerica. See NOTICE.
import { CircleDashed } from 'lucide-react'

import { t } from '../../i18n'

export function ChatContextStatus() {
  return (
    <div className="mt-1.5 flex items-center justify-end gap-1.5 px-1 text-xs text-tertiary">
      <CircleDashed aria-hidden className="size-3 shrink-0" />
      <span>{t('Context usage unavailable')}</span>
    </div>
  )
}
