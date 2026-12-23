import { t } from '../../i18n'

/** Asks before a card to stop the work is prepared, saying whether it can be taken up again. */
export function StopNotice({
  permanent,
  busy,
  onStop,
  onBack,
}: {
  permanent: boolean
  busy: boolean
  onStop: () => void
  onBack: () => void
}) {
  return (
    <div className="plugin-notice">
      <p>
        {permanent
          ? t('This permanently terminates the Devin session. It cannot be resumed.')
          : t('Interrupt this work? Work already performed remains in the service.')}
      </p>
      <div className="flex gap-3">
        <button className="plugin-button" disabled={busy} onClick={onStop}>
          {t('Prepare interruption')}
        </button>
        <button onClick={onBack}>{t('Back')}</button>
      </div>
    </div>
  )
}
