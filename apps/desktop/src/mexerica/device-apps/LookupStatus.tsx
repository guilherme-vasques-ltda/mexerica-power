import { Button } from '../../components/ui/button'
import { t } from '../../i18n'

import type { Lookup } from './lookup'

/** The shape of the list of apps while it loads, or one line on why it did not and a new try. */
export function LookupStatus({ query, error }: { query: Lookup; error: string }) {
  if (query.isError)
    return (
      <div className="flex flex-wrap items-center gap-2 text-secondary">
        <p role="status">{error}</p>
        <Button type="button" size="sm" variant="secondary" onClick={() => void query.refetch()}>
          {t('Retry')}
        </Button>
      </div>
    )

  return query.isPending ? (
    <div role="status" className="divide-y divide-line-control border-y border-line-control">
      <span className="sr-only">{t('Loading…')}</span>
      {[0, 1, 2].map((line) => (
        <div key={line} className="flex animate-pulse items-center gap-3 py-3">
          <div className="h-4 w-4 rounded bg-surface-muted" />
          <div className="flex-1 space-y-2">
            <div className="h-3.5 w-28 rounded bg-surface-muted" />
            <div className="h-3 w-48 max-w-full rounded bg-surface-muted" />
          </div>
          <div className="h-8 w-24 rounded-lg bg-surface-muted" />
        </div>
      ))}
    </div>
  ) : null
}
