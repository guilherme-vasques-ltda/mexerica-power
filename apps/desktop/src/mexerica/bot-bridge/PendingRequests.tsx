// Modified by Guilherme Vasques Ltda for Mexerica. See NOTICE.
import { locale, t } from '../../i18n'

import type { BridgeLink } from '../../../shared/mexerica/bot-bridge'

export function PendingRequests({ bots, channel }: { bots: BridgeLink[]; channel: string }) {
  const count = bots.reduce((total, bot) => {
    const pending = bot.conversations.find((grant) => grant.channel === channel)?.pendingCount

    return (
      total +
      (typeof pending === 'number' && Number.isSafeInteger(pending) && pending > 0 ? pending : 0)
    )
  }, 0)

  return count > 0 ? (
    <span className="text-xs text-secondary">
      {t('Pending requests: {count}', { count: new Intl.NumberFormat(locale).format(count) })}
    </span>
  ) : null
}
