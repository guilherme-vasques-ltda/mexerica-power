// Modified by Guilherme Vasques Ltda for Mexerica. See NOTICE.
import { Button } from '../../components/ui/button'
import { t } from '../../i18n'

import type { ReactNode } from 'react'

export function ComputerList({
  children,
  error,
  onRetry,
}: {
  children: ReactNode[] | undefined
  error: boolean
  onRetry: () => void
}) {
  if (!children && error)
    return (
      <div className="flex flex-wrap items-center gap-3 rounded-xl border border-line-control/60 bg-surface px-4 py-3 text-sm">
        <p role="status" className="text-secondary">
          {t('Could not load computers.')}
        </p>
        <Button size="sm" variant="secondary" onClick={onRetry}>
          {t('Retry')}
        </Button>
      </div>
    )

  if (!children)
    return (
      <div role="status" className="rounded-xl border border-line-control/60 bg-surface px-4 py-4">
        <span className="sr-only">{t('Loading…')}</span>
        <div aria-hidden className="space-y-3 motion-safe:animate-pulse">
          <div className="h-4 w-40 max-w-full rounded bg-surface-muted" />
          <div className="h-3 w-24 max-w-full rounded bg-surface-muted" />
          <div className="flex gap-3 border-t border-line-control/60 pt-3">
            {[0, 1, 2].map((gauge) => (
              <div key={gauge} className="h-1.5 flex-1 rounded-full bg-surface-muted" />
            ))}
          </div>
        </div>
      </div>
    )

  if (children.length === 0)
    return (
      <p className="rounded-xl border border-line-control/60 bg-surface px-4 py-4 text-sm text-secondary">
        {t('No computers available to this team yet.')}
      </p>
    )

  return (
    <ul aria-label={t('Computers')} className="space-y-3">
      {children}
    </ul>
  )
}
