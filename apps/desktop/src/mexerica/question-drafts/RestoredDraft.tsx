// Modified by Guilherme Vasques Ltda for Mexerica. See NOTICE.
import { Button } from '../../components/ui/button'
import { t } from '../../i18n'

export function RestoredDraft({ discard }: { discard: () => void }) {
  return (
    <div className="flex flex-wrap items-center gap-2 text-xs text-secondary">
      <span role="status">{t('Answer draft restored')}</span>
      <Button size="xs" variant="ghost" onClick={discard}>
        {t('Discard draft')}
      </Button>
    </div>
  )
}
