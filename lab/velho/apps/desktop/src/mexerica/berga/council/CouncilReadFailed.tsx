import { Button } from '../../../components/ui/button'
import { t } from '../../../i18n'

export function CouncilReadFailed({ onRetry }: { onRetry: () => void }) {
  return (
    <div className="flex flex-wrap items-center gap-2 text-[12px] text-secondary">
      <span role="status">{t('Could not load Council.')}</span>
      <Button size="sm" variant="secondary" onClick={onRetry}>
        {t('Retry')}
      </Button>
    </div>
  )
}
