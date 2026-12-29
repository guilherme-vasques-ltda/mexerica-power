import { t } from '../../i18n'

import type { ReactNode } from 'react'

/** What a request held, kept folded under its line once it is over. */
export function PocketMore({ children }: { children: ReactNode }) {
  return (
    <details className="text-[12px] text-secondary">
      <summary className="w-fit cursor-pointer">{t('View details')}</summary>
      <div className="mt-1.5">{children}</div>
    </details>
  )
}
