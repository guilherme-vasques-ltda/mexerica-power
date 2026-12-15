// What a person's post claims about the channel's Bots it names (MEP-792), checked before it is
// stored: each occurrence must be one of the channel's Bots, at the place the text shows its name.
import { AppError } from '@/lib/errors'

import { BOT_MENTION_MODES, MAX_BOT_MENTIONS } from './channel-bot-mention-types'
import { agentConversations } from './db/shared'

import type { BotMentionMode, ChannelBotMention } from './channel-bot-mention-types'
import type { AgentConversation } from './db/shared'

const invalid = (message: string) => new AppError(400, 'invalid_request', message)

/** What a Bot is called in a chip: its title, or its id while it has none, as the Desktop shows it. */
export const botMentionName = (bot: Pick<AgentConversation, 'sessionId' | 'title'>) =>
  bot.title?.trim() || bot.sessionId

/** Bot chips are a person's way to say who wakes; a Bot token's post wakes as any Bot's does. */
export function refuseBotTokenMentions(claimed: unknown): void {
  if (Array.isArray(claimed) && claimed.length > 0)
    throw invalid('A Bot token cannot post Bot mentions')
}

type Claim = { id: string; start: number; end: number; mode: BotMentionMode }

function readClaim(item: unknown, length: number): Claim {
  if (!item || typeof item !== 'object') throw invalid('botMentions entries must be objects')
  const { id, start, end, mode } = item as Record<string, unknown>

  if (typeof id !== 'string' || !id || id.length > 200)
    throw invalid('botMentions entries need a Bot id')
  if (
    typeof start !== 'number' ||
    typeof end !== 'number' ||
    !Number.isSafeInteger(start) ||
    !Number.isSafeInteger(end) ||
    start < 0 ||
    start >= end ||
    end > length
  )
    throw invalid('botMentions entries need a range inside the text')
  if (mode !== undefined && !BOT_MENTION_MODES.includes(mode as BotMentionMode))
    throw invalid('botMentions mode must be wake or reference')

  return { id, start, end, mode: (mode as BotMentionMode | undefined) ?? 'wake' }
}

/**
 * The post's Bot occurrences, named by the server and in text order. Nothing claimed costs no
 * query; anything wrong (a Bot not in the channel, a range that does not read `@Name`, ranges
 * that overlap) refuses the post, so a citation never falls back to a raw `@Name` that wakes.
 */
export async function resolveChannelBotMentions(
  channel: Pick<AgentConversation, 'agentSessionIds' | 'teamId'>,
  text: string,
  claimed: unknown,
): Promise<ChannelBotMention[]> {
  if (claimed === undefined || claimed === null) return []
  if (!Array.isArray(claimed)) throw invalid('botMentions must be a list')
  if (claimed.length === 0) return []
  if (claimed.length > MAX_BOT_MENTIONS)
    throw invalid(`botMentions may name at most ${String(MAX_BOT_MENTIONS)} occurrences`)
  const claims = claimed
    .map((item) => readClaim(item, text.length))
    .sort((a, b) => a.start - b.start)

  for (const [i, claim] of claims.entries())
    if (i > 0 && claim.start < claims[i - 1]!.end) throw invalid('botMentions ranges overlap')
  const members = new Set(channel.agentSessionIds ?? [])
  const ids = [...new Set(claims.map((claim) => claim.id))]

  if (!channel.teamId || ids.some((id) => !members.has(id)))
    throw invalid('botMentions must name Bots in this channel')
  const bots = await agentConversations()
    .find({ sessionId: { $in: ids }, teamId: channel.teamId })
    .project<Pick<AgentConversation, 'sessionId' | 'title'>>({ _id: 0, sessionId: 1, title: 1 })
    .toArray()
  const names = new Map(bots.map((bot) => [bot.sessionId, botMentionName(bot)]))

  return claims.map(({ id, start, end, mode }) => {
    const displayName = names.get(id)

    if (displayName === undefined) throw invalid('botMentions must name Bots in this channel')
    if (text.slice(start, end) !== `@${displayName}`)
      throw invalid('botMentions ranges must read as the Bot’s @name')

    return { id, displayName, start, end, mode }
  })
}
