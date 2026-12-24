import { Button } from '../../components/ui/button'
import { t } from '../../i18n'

export type Lookup = { isError: boolean; isPending: boolean; refetch: () => unknown }

/** One line while something loads, or why it did not and the way to try again. */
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

  return query.isPending ? <p role="status">{t('Loading…')}</p> : null
}
