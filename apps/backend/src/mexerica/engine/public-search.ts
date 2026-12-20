import { isDeepStrictEqual } from 'node:util'

import { z } from 'zod'

import { config } from '@/config'
import { DIRECT_SEARCH_MAX_COST_MICROS } from '@/config/mexerica-websearch'
import { isLiveBotOf } from '@/lib/agent/db/read-state'
import { agentConversations, agentMessages } from '@/lib/agent/db/shared'
import { ownerBotChat } from '@/lib/agent/decision-channel-reply'
import { liveChannels } from '@/lib/agent/live-channels'
import { activeRunForSession } from '@/lib/agent/run-admission'
import { requireRuntimeInstance } from '@/lib/claude-code-preview/runtime-catalog'
import { storedPick } from '@/lib/claude-code-preview/session-config-options'
import { toolError, toolResult } from '@/lib/mcp/protocol'

import { requireEmbedded } from './choice'
import {
  publicSearchCostUnavailable,
  publicSearchUnavailable,
  quotedSearch,
  searchDigest,
  searchQuery,
} from './public-search-policy'
import { ENGINE } from './report'

import type { ChatGrant } from './actions'
import type { SearchConsent } from './public-search-policy'
import type { AgentConversation } from '@/lib/agent/db/shared'
import type { PreviewToolContext } from '@/lib/claude-code-preview/preview-tool-context'
import type { ToolHandler } from '@/lib/mcp/protocol'

const binding = z
  .object({
    v: z.literal(1),
    runtime: z.string().min(1).max(256),
    model: z.string().min(1).max(200),
    connection: z.string().regex(/^engine-[a-f0-9-]{36}$/u),
    revision: z.string().uuid(),
  })
  .strict()
const validDomains = z
  .array(z.string().regex(/^(?:[a-z0-9](?:[a-z0-9-]{0,61}[a-z0-9])?\.)+[a-z]{2,63}$/u))
  .max(100)
const denied = () => toolError('The AI could not complete this request.')

export async function resolvePublicSearchOffer(
  bot: AgentConversation,
  teamId: string,
  requestedMaxCostMicros: number,
  queryDigest: string,
  expiresAt: number,
): Promise<{ consent: SearchConsent; connectionLabel: string }> {
  const policy = config.mexericaWebsearch
  const { enabled, installationCapMicros, teamCaps } = config.mexericaDirectSearch
  const blocked = validDomains.safeParse(policy.blockedDomains)
  const runtime = bot.runtimeId

  if (!enabled || !blocked.success || policy.allowedDomains.length || !runtime)
    throw publicSearchUnavailable()
  const target = await requireRuntimeInstance(teamId, runtime, bot.userId).catch(() => {
    throw publicSearchUnavailable()
  })
  const profile = requireEmbedded(target, bot.userId)
  const model = storedPick(bot.claudeCodePreview).model ?? profile.model
  const revision = profile.publicSearchRevision

  if (
    profile.kind !== 'card' ||
    profile.sourceInstanceId ||
    !model ||
    !revision ||
    !target.local?.online ||
    !target.local?.instanceId ||
    !(profile.models ?? [profile.model]).includes(model)
  )
    throw publicSearchUnavailable()

  const maxCostMicros = Math.min(
    DIRECT_SEARCH_MAX_COST_MICROS,
    requestedMaxCostMicros,
    installationCapMicros,
    teamCaps.get(teamId) ?? DIRECT_SEARCH_MAX_COST_MICROS,
  )
  const now = Date.now()
  const quote = quotedSearch(model, maxCostMicros, now)

  if (!quote) throw publicSearchCostUnavailable()
  if (expiresAt <= now) throw publicSearchUnavailable()

  return {
    connectionLabel: target.local.agentLabel ?? target.label,
    consent: {
      runtime,
      connection: target.local.instanceId,
      model,
      revision,
      priceRevision: quote.revision,
      anthropicVersion: quote.anthropicVersion,
      reservedCostMicros: quote.maxRequestCostMicros,
      maxOutputTokensPerSample: quote.maxOutputTokensPerSample,
      requestedMaxCostMicros,
      queryDigest,
      maxCostMicros,
      blockedDomains: Array.from(new Set(blocked.data)).sort((a, b) => a.localeCompare(b, 'en')),
      expiresAt: Math.min(expiresAt, quote.expiresAt),
    },
  }
}

export function eligiblePublicSearchBot(
  bot: AgentConversation | null,
  userId: string,
  teamId: string,
): bot is AgentConversation {
  return (
    isLiveBotOf(bot, userId, teamId) &&
    bot.agentRuntime === ENGINE &&
    !bot.workspace &&
    !bot.external &&
    !bot.webhookId &&
    !bot.delegation &&
    !bot.parentSessionId
  )
}

function liveBot(bot: AgentConversation | null, userId: string, teamId: string, turn: string) {
  return (
    eligiblePublicSearchBot(bot, userId, teamId) &&
    bot.claudeCodePreviewContext?.activeTurnKey === turn &&
    bot.claudeCodePreviewContext.activeTurnOrigin === 'trigger' &&
    !bot.claudeCodePreviewContext.activeScheduledTriggerId
  )
}

async function requestPost(channel: string, userId: string, messageId: string) {
  const post = await agentMessages().findOne({
    sessionId: channel,
    userId,
    messageId,
    signedInPostId: messageId,
    role: 'user',
    'metadata.sender.type': 'user',
    'metadata.sender.id': userId,
    'metadata.source': 'nuphos',
    'metadata.cliTokenId': { $exists: false },
    'metadata.unattested': { $exists: false },
    'metadata.replyTo': { $exists: false },
  })
  const part = post?.parts.length === 1 ? post.parts[0] : undefined
  const query =
    part && typeof part === 'object' && 'type' in part && part.type === 'text' && 'text' in part
      ? part.text
      : undefined
  const approved = post?.publicSearchConsent

  if (
    post?._id &&
    approved &&
    approved.expiresAt > Date.now() &&
    searchQuery(query) &&
    searchDigest(query) === approved.queryDigest
  )
    return { id: post._id, query, approved }
}

export async function requestedPublicSearch(
  bot: AgentConversation | null,
  scope: { userId: string; teamId: string; turn: string; stream: string },
) {
  const { userId, teamId, turn, stream } = scope
  const src = bot?.claudeCodePreviewContext?.notebookSource

  if (!src?.channelId || src.streamId !== stream || !liveBot(bot, userId, teamId, turn)) return

  return (await requestPost(src.channelId, userId, src.messageId))?.approved.revision
}

export function authorizePublicSearch(ctx: PreviewToolContext, grant: ChatGrant): ToolHandler {
  return async (raw) => {
    const parsed = binding.safeParse(raw)
    const { userId, teamId, sessionId } = ctx
    const channel = grant.channels[0]

    if (
      grant.publicSearch !== true ||
      !parsed.success ||
      parsed.data.runtime !== grant.runtime ||
      ctx.conversationOwnerUserId !== userId ||
      ctx.callerTurnKey !== grant.turn ||
      ctx.turnOrigin !== 'trigger' ||
      !channel ||
      grant.channels.length !== 1
    )
      return denied()

    try {
      const filter = { sessionId, userId, teamId }
      const bot = await agentConversations().findOne(filter)
      const source = bot?.claudeCodePreviewContext?.notebookSource

      if (
        !source ||
        source.channelId !== channel ||
        !bot ||
        !liveBot(bot, userId, teamId, grant.turn) ||
        bot.runtimeId !== grant.runtime ||
        (await ownerBotChat(sessionId, userId)) !== channel
      )
        return denied()

      const { model, connection, revision } = parsed.data
      const request = await requestPost(channel, userId, source.messageId)
      const current =
        request &&
        (
          await resolvePublicSearchOffer(
            bot,
            teamId,
            request.approved.requestedMaxCostMicros,
            searchDigest(request.query),
            request.approved.expiresAt,
          )
        ).consent

      if (
        !request ||
        !current ||
        current.model !== model ||
        current.connection !== connection ||
        current.revision !== revision ||
        !isDeepStrictEqual(current, request.approved) ||
        !(await active())
      )
        return denied()
      const consumed = await agentMessages().updateOne(
        { _id: request.id, publicSearchClaimed: { $exists: false } },
        { $set: { publicSearchClaimed: true } },
      )

      if (consumed.modifiedCount !== 1 || !(await active())) return denied()
      const expiresAt = Math.min(current.expiresAt, Date.now() + 5000)

      if (expiresAt <= Date.now()) return denied()

      return toolResult({
        v: 1,
        team: teamId,
        bot: sessionId,
        runtime: grant.runtime,
        turn: grant.turn,
        payer: userId,
        model,
        connection,
        revision,
        channel,
        query: request.query,
        blockedDomains: current.blockedDomains,
        priceRevision: current.priceRevision,
        anthropicVersion: current.anthropicVersion,
        reservedCostMicros: current.reservedCostMicros,
        maxOutputTokensPerSample: current.maxOutputTokensPerSample,
        maxCostMicros: current.maxCostMicros,
        expiresAt,
      })

      async function active() {
        if (!source) return false
        const count = await agentConversations().countDocuments(
          {
            ...filter,
            runtimeId: grant.runtime,
            archivedAt: { $exists: false },
            'claudeCodePreviewContext.activeTurnKey': grant.turn,
            'claudeCodePreviewContext.notebookSource.streamId': source.streamId,
            'claudeCodePreviewContext.notebookSource.messageId': source.messageId,
          },
          { limit: 1 },
        )
        const run = count && (await activeRunForSession(userId, sessionId))

        if (!run || run.actorUserId !== userId || run.streamId !== source.streamId) return false
        const audience = await liveChannels(userId, run)

        return audience?.length === 1 && audience[0] === channel
      }
    } catch {
      return denied()
    }
  }
}
