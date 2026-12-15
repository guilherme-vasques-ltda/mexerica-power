// Modified by Guilherme Vasques Ltda for Mexerica. See NOTICE.
import { t } from '../../i18n'

/** Leaving a form with something typed asks first; nothing is kept once discarded. */
export function DiscardPrompt({
  onKeep,
  onDiscard,
}: {
  onKeep: () => void
  onDiscard: () => void
}) {
  return (
    <div role="alertdialog" aria-label={t('Discard draft?')} className="plugin-notice">
      <p>{t('Discard draft?')}</p>
      <div className="mt-2 flex gap-3">
        <button type="button" className="plugin-button" onClick={onKeep}>
          {t('Keep editing')}
        </button>
        <button type="button" className="plugin-button" onClick={onDiscard}>
          {t('Discard draft')}
        </button>
      </div>
    </div>
  )
}
