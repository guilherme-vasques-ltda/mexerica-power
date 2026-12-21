import { Loader2, RotateCcw } from 'lucide-react'

import { Button } from '../../components/ui/button'
import { t } from '../../i18n'

/** Asks to wake the Box again once waking it failed; the backend joins a resume already under way. */
export function BoxWakeRetry({ busy, onClick }: { busy: boolean; onClick: () => void }) {
  return (
    <div className="mt-2">
      <Button size="sm" variant="secondary" disabled={busy} onClick={onClick}>
        {busy ? (
          <Loader2 aria-hidden className="h-3 w-3 animate-spin" />
        ) : (
          <RotateCcw aria-hidden className="h-3 w-3" />
        )}
        {t('Try again')}
      </Button>
    </div>
  )
}
