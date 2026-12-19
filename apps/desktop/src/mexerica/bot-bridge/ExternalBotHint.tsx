// Modified by Guilherme Vasques Ltda for Mexerica. See NOTICE.
import { t } from '../../i18n'

import type { BridgeLink } from '../../../shared/mexerica/bot-bridge'

/** Below the composer once a message waits for Grok: notified by its routine, or only when asked. */
export function ExternalBotHint({ bots = [] }: { bots?: readonly BridgeLink[] }) {
  const rung = bots.some((bot) => bot.bell?.configured && bot.bell.on)

  return (
    <p role="status" className="px-3 py-1.5 text-[12px] text-secondary">
      {rung
        ? t('Grok was notified and answers here.')
        : t('Grok reads it when you ask there: tell Grok “check my messages on Mexerica”')}
    </p>
  )
}
