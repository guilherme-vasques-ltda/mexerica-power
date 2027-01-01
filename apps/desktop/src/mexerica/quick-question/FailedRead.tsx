import { Button } from '../../components/ui/button'
import { t } from '../../i18n'

/** Something the preview needs could not be read: say so and let the person ask again. */
export function FailedRead({ onRetry }: { onRetry: () => void }) {
  return (
    <div className="flex flex-wrap items-center gap-2 text-xs text-secondary">
      <p role="alert">{t('Check your connection and try again.')}</p>
      <Button type="button" variant="ghost" size="xs" onClick={onRetry}>
        {t('Try again')}
      </Button>
    </div>
  )
}
