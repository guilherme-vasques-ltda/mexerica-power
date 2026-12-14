import { t } from '../../../i18n'
import { Button } from '../../ui/button'

export function OfflineComposeAction({ submit }: { submit: () => void }) {
  return (
    <Button size="sm" variant="secondary" className="mb-2" onClick={submit}>
      {t('Send when online')}
    </Button>
  )
}
