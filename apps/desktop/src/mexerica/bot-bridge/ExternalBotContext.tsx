// Modified by Guilherme Vasques Ltda for Mexerica. See NOTICE.
import { StatusDot } from '../../components/ui/status-dot'
import { t } from '../../i18n'

import { isAgentLink } from '../../../shared/mexerica/bot-bridge'

import { agentStateText, agentStateTone, connectionTitle } from './agentState'
import { dotsLateText, dotsStateText, missedCheckIn } from './dotsState'
import { museStateText } from './museState'
import { bridgeState } from './connectionState'
import { conversationLinks } from './conversationLinks'
import { PendingRequests } from './PendingRequests'
import { stateText, stateTone, useNow } from './stateText'

import type { BridgeLink } from '../../../shared/mexerica/bot-bridge'
import type { ExternalAsk } from './conversationLinks'

/** The chat's header line: where the Grok connection stands; a click opens its page. */
export function ExternalBotContext({
  channel,
  bots,
  lastAsk,
  onOpen,
}: {
  channel: string
  bots: BridgeLink[]
  lastAsk?: ExternalAsk
  onOpen: () => void
}) {
  const now = useNow()
  const { focus: bot, active, total } = conversationLinks(bots, channel, now, lastAsk)

  if (!total) return null
  const agent = bot && isAgentLink(bot)
  const state = bot ? bridgeState(bot, channel, now) : undefined
  const missed = bot?.providerId === 'dots' ? missedCheckIn(bot, channel, now) : undefined
  const text =
    !bot || !state
      ? t('Connections')
      : agent
        ? agentStateText(bot, channel)
        : bot.providerId === 'dots'
          ? dotsStateText(state, now)
          : bot.providerId === 'muse'
            ? museStateText(state, now)
            : stateText(state, now)

  return (
    <div className="flex min-w-0 flex-wrap items-center gap-x-2">
      <button
        type="button"
        title={bot ? connectionTitle(bot) : t('Connections')}
        className="flex items-center gap-1.5 rounded px-2 py-1 text-start text-xs text-secondary hover:bg-state-hover"
        onClick={onOpen}
      >
        {bot && state && (
          <StatusDot
            tone={agent ? agentStateTone(bot) : missed === undefined ? stateTone(state) : 'warning'}
            label={text}
          />
        )}
        {bot && total > 1 ? `${bot.name} · ${text}` : text}
      </button>
      {missed !== undefined && (
        <span className="text-xs text-status-warning">
          {dotsLateText(missed, bot?.schedule?.timeZone)}
        </span>
      )}
      <PendingRequests bots={active} channel={channel} />
    </div>
  )
}
