// Modified by Guilherme Vasques Ltda for Mexerica. See NOTICE.
import { StatusDot } from '../../components/ui/status-dot'
import { t } from '../../i18n'

import { bridgeState } from './connectionState'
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
  const state = bridgeState(bot, channel, now)
  const text = stateText(state, now)

  return (
    <button
      type="button"
      title={t('Connection with Grok')}
      className="flex items-center gap-1.5 rounded px-2 py-1 text-xs text-secondary hover:bg-state-hover"
      onClick={onOpen}
    >
      <StatusDot tone={stateTone(state)} label={text} />
      {text}
    </button>
  )
}
