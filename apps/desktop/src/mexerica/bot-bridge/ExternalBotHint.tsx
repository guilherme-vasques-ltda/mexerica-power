// Modified by Guilherme Vasques Ltda for Mexerica. See NOTICE.
import { t } from '../../i18n'

import { isAgentLink } from '../../../shared/mexerica/bot-bridge'

import { agentHint, agentStateText } from './agentState'
import { checkInWords, linkHours, missedCheckIn, missedCheckInHelp } from './dotsState'
import { MUSE_EVERY_MINUTES } from './museState'
import { bridgeState } from './connectionState'
import { useNow } from './stateText'

import type { BridgeLink } from '../../../shared/mexerica/bot-bridge'

/** Below the composer once a message waits for Grok: notified by its routine, or only when asked. */
export function ExternalBotHint({
  bots = [],
  channel,
}: {
  bots?: readonly BridgeLink[]
  channel?: string
}) {
  const now = useNow()
  const bot = bots.find((item) => item.conversations.some((c) => c.channel === channel))
  const state = bot && channel ? bridgeState(bot, channel, now) : undefined
  const notified = bot?.bell?.configured && bot.bell.on

  if (bot?.providerId === 'dots') {
    const words = checkInWords(linkHours(bot))

    return (
      <p role="status" className="px-3 py-1.5 text-[12px] text-secondary">
        {missedCheckIn(bot, now) === undefined
          ? t(
              'Dots reads it at its next check-in (every hour, from {from} to {to}) and answers in this conversation.',
              { from: words.from, to: words.to },
            )
          : missedCheckInHelp()}
      </p>
    )
  }
  if (bot?.providerId === 'muse')
    return (
      <p role="status" className="px-3 py-1.5 text-[12px] text-secondary">
        {t('Muse comes by every {n} minutes and answers here.', { n: MUSE_EVERY_MINUTES })}
      </p>
    )
  if (bot && isAgentLink(bot))
    return (
      <p role="status" className="px-3 py-1.5 text-[12px] text-secondary">
        {(bot.agent?.failed || bot.agent?.stopped) && channel
          ? agentStateText(bot, channel)
          : agentHint(bot)}
      </p>
    )

  return (
    <p role="status" className="px-3 py-1.5 text-[12px] text-secondary">
      {state?.kind === 'missed'
        ? t('Grok did not answer the notice. Ask there: “check my messages on Mexerica”.')
        : notified
          ? t('Grok was notified and answers here.')
          : t('Grok reads it when you ask there: tell Grok “check my messages on Mexerica”')}
    </p>
  )
}
