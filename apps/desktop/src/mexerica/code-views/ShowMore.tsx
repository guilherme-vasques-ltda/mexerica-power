import { Button } from '../../components/ui/button'
import { t } from '../../i18n'

export function ShowMore({
  onClick,
  label = t('Show more'),
}: {
  onClick: () => void
  label?: string
}) {
  return (
    <Button variant="ghost" size="sm" onClick={onClick}>
      {label}
    </Button>
  )
}
