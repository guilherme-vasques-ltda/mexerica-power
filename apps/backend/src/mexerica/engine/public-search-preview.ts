import { randomUUID } from 'node:crypto'
import { isDeepStrictEqual } from 'node:util'

import { DIRECT_SEARCH_MAX_COST_MICROS } from '@/config/mexerica-websearch'
import { agentConversations } from '@/lib/agent/db/shared'
import { ownerBotChat } from '@/lib/agent/decision-channel-reply'

import { resolvePublicSearchOffer } from './public-search'
import { publicSearchUnavailable, searchDigest } from './public-search-policy'
import { eligiblePublicSearchBot } from './public-search-scope'

import type { AgentConversation } from '@/lib/agent/db/shared'

type SearchInput = {
  userId: string
  teamId: string
  signInId: string
  query: string
  maxCostMicros: number
}

async function publicSearchBot(
  channel: AgentConversation,
  { userId, teamId }: Pick<SearchInput, 'userId' | 'teamId'>,
) {
  const sessionId = channel.agentSessionIds?.length === 1 ? channel.agentSessionIds[0] : undefined

  if (!sessionId || channel.userId !== userId || channel.teamId !== teamId || channel.group)
    throw publicSearchUnavailable()
  const bot = await agentConversations().findOne({ sessionId, teamId })

  if (
    !eligiblePublicSearchBot(bot, userId, teamId) ||
    (await ownerBotChat(sessionId, userId)) !== channel.sessionId
  )
    throw publicSearchUnavailable()

  return bot
}

function chatFilter(channel: AgentConversation, scope: SearchInput, botId: string) {
  return {
    sessionId: channel.sessionId,
    userId: scope.userId,
    teamId: scope.teamId,
    kind: 'channel' as const,
    agentSessionIds: [botId],
    generalAccess: 'none' as const,
    archivedAt: { $exists: false },
  }
}

export async function previewPublicSearch(channel: AgentConversation, scope: SearchInput) {
  const bot = await publicSearchBot(channel, scope)
  const { consent, connectionLabel } = await resolvePublicSearchOffer(
    bot,
    scope.teamId,
    scope.maxCostMicros,
    searchDigest(scope.query),
    Date.now() + 120_000,
  )
  const offerId = randomUUID()
  const saved = await agentConversations().updateOne(chatFilter(channel, scope, bot.sessionId), {
    $set: {
      publicSearchPreview: {
        id: offerId,
        botId: bot.sessionId,
        signInDigest: searchDigest(scope.signInId),
        consent,
      },
    },
  })

  if (saved.modifiedCount !== 1) throw publicSearchUnavailable()

  return {
    v: 1,
    offerId,
    query: scope.query,
    connection: { provider: 'anthropic' as const, label: connectionLabel, model: consent.model },
    payer: 'connection_owner' as const,
    currency: 'USD' as const,
    requestedMaxCostMicros: consent.requestedMaxCostMicros,
    maxCostMicros: consent.maxCostMicros,
    reservedCostMicros: consent.reservedCostMicros,
    actualCostMicros: null,
    expiresAt: consent.expiresAt,
  }
}

export async function publicSearchAvailable(
  channel: AgentConversation,
  scope: Pick<SearchInput, 'userId' | 'teamId'>,
) {
  const bot = await publicSearchBot(channel, scope)

  await resolvePublicSearchOffer(
    bot,
    scope.teamId,
    DIRECT_SEARCH_MAX_COST_MICROS,
    '',
    Date.now() + 120_000,
  )

  return true
}

export async function confirmPublicSearch(
  channel: AgentConversation,
  scope: SearchInput & { offerId: string },
) {
  const bot = await publicSearchBot(channel, scope)
  const offer = channel.publicSearchPreview
  const queryDigest = searchDigest(scope.query)
  const signInDigest = searchDigest(scope.signInId)

  if (
    !offer ||
    offer.botId !== bot.sessionId ||
    offer.id !== scope.offerId ||
    offer.signInDigest !== signInDigest ||
    offer.consent.queryDigest !== queryDigest ||
    offer.consent.requestedMaxCostMicros !== scope.maxCostMicros ||
    offer.consent.expiresAt <= Date.now()
  )
    throw publicSearchUnavailable()
  const { consent } = await resolvePublicSearchOffer(
    bot,
    scope.teamId,
    scope.maxCostMicros,
    queryDigest,
    offer.consent.expiresAt,
  )

  if (!isDeepStrictEqual(offer.consent, consent)) throw publicSearchUnavailable()
  const claimed = await agentConversations().updateOne(
    {
      ...chatFilter(channel, scope, bot.sessionId),
      'publicSearchPreview.id': offer.id,
      'publicSearchPreview.signInDigest': signInDigest,
      'publicSearchPreview.consent.expiresAt': { $gt: Date.now() },
    },
    { $unset: { publicSearchPreview: '' } },
  )

  if (claimed.modifiedCount !== 1) throw publicSearchUnavailable()

  return { bot, consent }
}
