// Modified by Guilherme Vasques Ltda for Mexerica. See NOTICE.
import { StatusDot } from '../../components/ui/status-dot'

import { isAgentLink } from '../../../shared/mexerica/bot-bridge'

import { agentStateText, agentStateTone, connectionTitle } from './agentState'
import { dotsStateText, missedCheckIn } from './dotsState'
import { museStateText } from './museState'
import { bridgeState } from './connectionState'
import { PendingRequests } from './PendingRequests'
import { stateText, stateTone, useNow } from './stateText'

import type { BridgeLink } from '../../../shared/mexerica/bot-bridge'

/** The chat's header line: where the Grok connection stands; a click opens its page. */
export function ExternalBotContext({
  channel,
  bots,
  onOpen,
}: {
  channel: string
  bots: BridgeLink[]
  onOpen: () => void
}) {
  const now = useNow()
  const bot = bots.find((item) => item.conversations.some((c) => c.channel === channel))

  if (!bot) return null
  const agent = isAgentLink(bot)
  const state = bridgeState(bot, channel, now)
  const missed = bot.providerId === 'dots' ? missedCheckIn(bot, channel, now) : undefined
  const text = agent
    ? agentStateText(bot, channel)
    : bot.providerId === 'dots'
      ? dotsStateText(state, now, missed, bot.schedule?.timeZone)
      : bot.providerId === 'muse'
        ? museStateText(state, now)
        : stateText(state, now)

  return (
    <div className="flex min-w-0 flex-wrap items-center gap-x-2">
      <button
        type="button"
        title={connectionTitle(bot)}
        className="flex items-center gap-1.5 rounded px-2 py-1 text-start text-xs text-secondary hover:bg-state-hover"
        onClick={onOpen}
      >
        <StatusDot
          tone={agent ? agentStateTone(bot) : missed === undefined ? stateTone(state) : 'warning'}
          label={text}
        />
        {text}
      </button>
      <PendingRequests bots={bots} channel={channel} />
    </div>
  )
}
