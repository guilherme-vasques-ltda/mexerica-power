import { t } from '../../../i18n'

import type { ReactNode } from 'react'

/** Select-only question notice: where to make the selection, then Snooze and Dismiss. */
export function SelectToAnswer({ children }: { children: ReactNode }) {
  return (
    <div className="flex flex-wrap items-center gap-2 pt-3 first:pt-0">
      <span className="text-[12px] text-secondary">
        {t('Select what it asks for in the credential picker to answer.')}
      </span>
      {children}
    </div>
  )
}
