import { Button } from '../../components/ui/button'
import { t } from '../../i18n'

export function ShowMore({ onClick }: { onClick: () => void }) {
  return (
    <Button variant="ghost" size="sm" onClick={onClick}>
      {t('Show more')}
    </Button>
  )
}
