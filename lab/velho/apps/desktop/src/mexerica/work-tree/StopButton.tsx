import { Square } from 'lucide-react'

import { IconButton } from '../../components/ui/icon-button'
import { t } from '../../i18n'

/** Stops one line of a card. Filled, so a list of them does not read as boxes to check. */
export const StopButton = ({
  title,
  disabled,
  onClick,
}: {
  title: string
  disabled?: boolean
  onClick: () => void
}) => (
  <IconButton
    size="sm"
    icon={<Square aria-hidden className="scale-75 fill-current" />}
    label={t('Stop “{title}”', { title })}
    disabled={disabled}
    onClick={onClick}
  />
)
