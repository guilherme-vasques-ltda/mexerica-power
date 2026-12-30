// Modified by Guilherme Vasques Ltda for Mexerica. See NOTICE.
import { t } from '../../i18n'

import { isAgentLink } from '../../../shared/mexerica/bot-bridge'

import { agentHint, agentStateText } from './agentState'
import { dotsScheduleText, linkHours, missedCheckIn, missedCheckInHelp } from './dotsState'
import { bridgeState } from './connectionState'
import { conversationLinks } from './conversationLinks'
import { grokHint } from './deliveryText'
import { useNow } from './stateText'

import type { BridgeLink } from '../../../shared/mexerica/bot-bridge'
import type { ExternalAsk } from './conversationLinks'
import type { ReactNode } from 'react'

/** Below the composer once a message waits for Grok: where the reply lands, or how to ask for it. */
export function ExternalBotHint({
  bots,
  channel,
  lastAsk,
  fallback,
}: {
  bots: readonly BridgeLink[]
  channel: string
  lastAsk?: ExternalAsk
  fallback?: ReactNode
}) {
  const now = useNow()
  const { pending: bot, hasPending } = conversationLinks(bots, channel, now, lastAsk)

  if (!bot) return hasPending ? null : (fallback ?? null)
  if (bot.providerId === 'dots')
    return (
      <p role="status" className="px-3 py-1.5 text-[12px] text-secondary">
        {missedCheckIn(bot, channel, now) === undefined
          ? dotsScheduleText(linkHours(bot))
          : missedCheckInHelp(bot.name)}
      </p>
    )
  if (bot.providerId === 'muse')
    return (
      <p role="status" className="px-3 py-1.5 text-[12px] text-secondary">
        {t('Ask {service} to check in manually.', { service: bot.name })}
      </p>
    )
  if (isAgentLink(bot))
    return (
      <p role="status" className="px-3 py-1.5 text-[12px] text-secondary">
        {bot.agent?.failed || bot.agent?.stopped ? agentStateText(bot, channel) : agentHint(bot)}
      </p>
    )

  return (
    <p role="status" className="px-3 py-1.5 text-[12px] text-secondary">
      {grokHint(bot, bridgeState(bot, channel, now))}
    </p>
  )
}
