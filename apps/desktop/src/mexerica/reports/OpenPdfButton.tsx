import { Button } from '../../components/ui/button'
import { t } from '../../i18n'

import { canPrintReports } from './availability'

export function OpenPdfButton(props: { disabled: boolean; onClick: () => void }) {
  if (!canPrintReports()) return null

  return (
    <Button variant="secondary" size="sm" className="relative z-10" {...props}>
      {t('Open PDF')}
    </Button>
  )
}
