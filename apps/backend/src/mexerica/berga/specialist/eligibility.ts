import { isBot } from '@/lib/agent/db/access'
import { agentConversations, agentMessages } from '@/lib/agent/db/shared'
import { ownerBotChat } from '@/lib/agent/decision-channel-reply'
import { externalLinks, internal } from '@/mexerica/internal-audience'
import { isProjectBot } from '@/mexerica/projects/bot-marker'

import { isVerifiedOwnerHumanMessage } from '../autopilot-excerpt'
import { record } from '../history-parts'
import { isBerga } from '../marker'
import { proposals } from '../proposal-store'
import { routingSources } from '../routing-candidates'
import { routeLocale } from '../routing-text'
import { catalogBerga } from '../routing-catalog'

import { safeExcerpt } from './match'

import type { BergaScope } from '../marker'
import type { AgentConversation } from '@/lib/agent/db/shared'

export function privateRoot(
  row: AgentConversation & { managerIds?: string[]; botToBot?: true },
  scope: BergaScope,
  links: Set<string>,
) {
  return (
    row.userId === scope.userId &&
    internal(row, scope.teamId, links) &&
    !row.kind &&
    row.generalAccess === 'none' &&
    !row.public &&
    !row.group &&
    !row.botToBot &&
    !row.managerIds?.length &&
    !row.botTopicOf &&
    !row.parentSessionId &&
    !row.delegation &&
    !row.meeting &&
    !row.externalBotDirectLink &&
    !row.externalBotPrivateRoom &&
    !row.agentSessionIds?.length &&
    !row.originChannelIds?.length &&
    !row.participantIds?.some((id) => id !== scope.userId) &&
    !isProjectBot(row) &&
    (isBerga(row) || (isBot(row) && !row.reservedFromBots))
  )
}

export async function privateOrigin(scope: BergaScope, sessionId: string) {
  const row = await agentConversations().findOne({ ...scope, sessionId })

  if (!row) return
  const botId =
    row.kind === 'channel' && row.agentSessionIds?.length === 1 ? row.agentSessionIds[0] : undefined
  const ids = botId ? [row.sessionId, botId] : [row.sessionId]
  const links = await externalLinks(ids)

  if (!botId) return privateRoot(row, scope, links) ? { bot: row, sessionId } : undefined

  if (
    !internal(row, scope.teamId, links) ||
    row.public ||
    row.group ||
    row.generalAccess !== 'none' ||
    row.participantIds?.some((id) => id !== scope.userId) ||
    (await ownerBotChat(botId, scope.userId)) !== sessionId
  )
    return
  const bot = await agentConversations().findOne({ ...scope, sessionId: botId })

  return bot && privateRoot(bot, scope, links)
    ? { bot, sessionId, channelId: sessionId }
    : undefined
}

export type Origin = NonNullable<Awaited<ReturnType<typeof privateOrigin>>>

export async function latestRequest(scope: BergaScope, origin: Origin) {
  const message = await agentMessages().findOne(
    {
      sessionId: origin.sessionId,
      userId: scope.userId,
      role: 'user',
      moderationRemovedAt: { $exists: false },
    },
    { sort: { index: -1 } },
  )

  if (
    !message ||
    !isVerifiedOwnerHumanMessage(message, scope.userId) ||
    message.metadata?.requestId ||
    message.metadata?.replyTo ||
    message.metadata?.mentions?.length ||
    message.metadata?.botMentions?.length
  )
    return
  // Quote/attachment parts and special cards are left in the original conversation.
  const parts = message.parts.map(record)

  if (parts.some((part) => part?.type !== 'text' || typeof part.text !== 'string')) return
  const text = parts
    .map((part) => part?.text)
    .join('\n')
    .trim()

  return (await safeExcerpt(text))
    ? { messageId: message.messageId, text, sentAt: message.createdAt }
    : undefined
}

/** The Agent's own proposal for this request is the offer the person sees, answered or not. */
export async function alreadyProposed(scope: BergaScope, origin: Origin, since: Date) {
  return Boolean(
    await proposals().findOne(
      {
        ...scope,
        'action.kind': 'handoff',
        originSessionId: origin.bot.sessionId,
        originChannelId: origin.channelId ?? { $exists: false },
        createdAt: { $gte: since },
      },
      { projection: { _id: 1 } },
    ),
  )
}

export const specialistCatalog = { catalogBerga }

export async function eligibleSpecialists(scope: BergaScope, origin: Origin, locale: string) {
  const [catalog, machines] = await Promise.all([
    specialistCatalog.catalogBerga(scope, { locale, forAgent: true }),
    routingSources.ownMachines(scope, routeLocale(locale)),
  ])
  const candidates = catalog.filter(
    (bot) =>
      bot.owned &&
      bot.access === 'delegate' &&
      bot.ready &&
      !bot.busy &&
      bot.botId !== origin.bot.sessionId,
  )

  if (!candidates.length) return []
  const ids = candidates.map(({ botId }) => botId)
  const [rows, links] = await Promise.all([
    agentConversations()
      .find({ ...scope, sessionId: { $in: ids } })
      .toArray(),
    externalLinks(ids),
  ])
  const live = new Map(
    rows
      .filter(
        (row) =>
          privateRoot(row, scope, links) &&
          !isBerga(row) &&
          !row.workspace &&
          row.runtimeId &&
          machines.candidates.has(row.runtimeId) &&
          !machines.candidates.get(row.runtimeId)?.blocked &&
          row.botOnboarding !== 'pending' &&
          row.botOnboarding !== 'active',
      )
      .map((row) => [row.sessionId, row]),
  )

  return candidates.flatMap((candidate) => {
    const bot = live.get(candidate.botId)

    return bot ? [{ ...candidate, bot }] : []
  })
}
