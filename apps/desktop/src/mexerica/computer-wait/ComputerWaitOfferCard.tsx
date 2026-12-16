import { CloudOff } from 'lucide-react'
import { useId } from 'react'

import { Button } from '../../components/ui/button'
import { t } from '../../i18n'

export type OfferedSendActions = {
  /** The offline computer's name, when the server knows it. */
  computerName?: string
  busy: boolean
  /** Holds the same message up to 24 hours, sent when the computer comes back. */
  hold: () => void
  /** Sends it as an ordinary message, which fails or queues as it would have. */
  tryNormally: () => void
  /** Puts it back in the composer, sent nowhere. */
  keepEditing: () => void
}

/**
 * A send refused mid-way because its computer went offline (MEP-796). Nothing was stored: the
 * message waits here for its sender, who alone decides whether the server may hold it.
 */
export function ComputerWaitOfferCard({
  computerName,
  busy,
  hold,
  tryNormally,
  keepEditing,
}: OfferedSendActions) {
  const titleId = useId()

  return (
    <div
      role="alertdialog"
      aria-labelledby={titleId}
      className="mb-2 flex flex-col gap-2 rounded-lg border border-line-control/80 bg-surface-muted px-3 py-2"
    >
      <div className="flex items-start gap-2">
        <CloudOff aria-hidden className="mt-0.5 h-4 w-4 shrink-0 text-warning" strokeWidth={2} />
        <div className="min-w-0 flex-1">
          <div id={titleId} className="text-[12.5px] font-medium text-main">
            {computerName
              ? t('{computer} went offline', { computer: computerName })
              : t('Computer offline')}
          </div>
          <div className="text-[12px] text-secondary">
            {t(
              'Your message was not sent. You can wait up to 24 hours: it is sent automatically when the computer comes back online.',
            )}
          </div>
        </div>
      </div>
      <div className="flex flex-wrap justify-end gap-1">
        <Button size="sm" variant="ghost" disabled={busy} onClick={keepEditing}>
          {t('Keep editing')}
        </Button>
        <Button size="sm" variant="ghost" disabled={busy} onClick={tryNormally}>
          {t('Try sending normally')}
        </Button>
        <Button size="sm" variant="secondary" disabled={busy} onClick={hold}>
          {t('Send and wait for the computer to come back online')}
        </Button>
      </div>
    </div>
  )
}
