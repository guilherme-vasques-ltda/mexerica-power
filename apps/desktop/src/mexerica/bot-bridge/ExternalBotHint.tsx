// Modified by Guilherme Vasques Ltda for Mexerica. See NOTICE.
import { t } from '../../i18n'

/** Below the composer once a message waits for Grok: Grok reads only when asked there. */
export function ExternalBotHint() {
  return (
    <p role="status" className="px-3 py-1.5 text-[12px] text-secondary">
      {t('Grok reads it when you ask there: tell Grok “check my messages on Mexerica”')}
    </p>
  )
}
