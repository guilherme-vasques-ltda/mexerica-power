// Modified by Guilherme Vasques Ltda for Mexerica. See NOTICE.
import type { BridgeLink } from '../../../shared/mexerica/bot-bridge'

export type ExternalAsk = { channel: string; link: string }

export function conversationLinks(
  bots: readonly BridgeLink[],
  channel: string,
  now: number,
  lastAsk?: ExternalAsk,
) {
  const entries = bots.flatMap((bot) => {
    const grant = bot.conversations.find((item) => item.channel === channel)

    return grant ? [{ bot, grant }] : []
  })
  const active = entries.filter(
    ({ bot, grant }) => !grant.paused && (!bot.expiresAt || Date.parse(bot.expiresAt) > now),
  )
  const pending = active.filter(({ bot, grant }) =>
    grant.pendingCount !== undefined
      ? grant.pendingCount > 0
      : (grant.waiting ??
        (active.length === 1 &&
          bot.seenAt === undefined &&
          lastAsk?.channel === channel &&
          lastAsk.link === bot.id)),
  )
  const focus = pending.length > 0 ? pending : active.length > 0 ? active : entries

  return {
    total: entries.length,
    active: active.map(({ bot }) => bot),
    hasPending: pending.length > 0,
    pending: pending.length === 1 ? pending[0]?.bot : undefined,
    focus: focus.length === 1 ? focus[0]?.bot : undefined,
  }
}
