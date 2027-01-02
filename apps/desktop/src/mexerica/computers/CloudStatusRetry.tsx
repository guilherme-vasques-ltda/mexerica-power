import { Button } from '../../components/ui/button'
import { t } from '../../i18n'

export const CloudStatusRetry = ({ onRetry }: { onRetry: () => void }) => (
  <p role="status" className="flex flex-wrap items-center gap-2 text-xs text-secondary">
    {t('Could not check Mexerica Cloud.')}
    <Button size="xs" variant="ghost" onClick={onRetry}>
      {t('Try again')}
    </Button>
  </p>
)
