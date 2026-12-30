// Modified by Guilherme Vasques Ltda for Mexerica. See NOTICE.
import { t } from '../../i18n'

import { isAgentLink } from '../../../shared/mexerica/bot-bridge'

import { agentHint, agentStateText } from './agentState'
import { dotsScheduleText, linkHours, missedCheckIn, missedCheckInHelp } from './dotsState'
import { bridgeState } from './connectionState'
import { grokHint } from './deliveryText'
import { useNow } from './stateText'

import type { BridgeLink } from '../../../shared/mexerica/bot-bridge'

/** Below the composer once a message waits for Grok: where the reply lands, or how to ask for it. */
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

  if (bot?.providerId === 'dots')
    return (
      <p role="status" className="px-3 py-1.5 text-[12px] text-secondary">
        {!channel || missedCheckIn(bot, channel, now) === undefined
          ? dotsScheduleText(linkHours(bot))
          : missedCheckInHelp()}
      </p>
    )
  if (bot?.providerId === 'muse')
    return (
      <p role="status" className="px-3 py-1.5 text-[12px] text-secondary">
        {t('Ask {service} to check in manually.', { service: 'Muse' })}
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
      {grokHint(bot ?? {}, state)}
    </p>
  )
}
