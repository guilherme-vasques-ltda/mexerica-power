import { isDeepStrictEqual } from 'node:util'

import { z } from 'zod'

import { config } from '@/config'
import { DIRECT_SEARCH_MAX_COST_MICROS } from '@/config/mexerica-websearch'
import { agentMessages } from '@/lib/agent/db/shared'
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
import { livePublicSearchBot, searchTurn } from './public-search-scope'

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

async function requestPost(
  channel: string,
  userId: string,
  messageId: string,
  claimedTurn?: string,
) {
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
    ...(claimedTurn ? { publicSearchClaimed: true, publicSearchClaimedTurn: claimedTurn } : {}),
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
    (claimedTurn || approved.expiresAt > Date.now()) &&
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

  if (!src?.channelId || src.streamId !== stream || !livePublicSearchBot(bot, userId, teamId, turn))
    return

  return (await requestPost(src.channelId, userId, src.messageId))?.approved.revision
}

export async function consumePublicSearchPost(
  ctx: PreviewToolContext,
  grant: ChatGrant,
  channel: string,
) {
  const turn = await searchTurn(ctx, grant)

  if (turn?.channel !== channel) return false
  const request = await requestPost(channel, ctx.userId, turn.messageId, grant.turn)

  if (!request || !(await turn.active())) return false
  const consumed = await agentMessages().updateOne(
    {
      _id: request.id,
      publicSearchClaimed: true,
      publicSearchClaimedTurn: grant.turn,
      publicSearchPostConsumed: { $exists: false },
      'publicSearchConsent.queryDigest': request.approved.queryDigest,
    },
    { $set: { publicSearchPostConsumed: true } },
  )

  return consumed.modifiedCount === 1 && (await turn.active())
}

export function authorizePublicSearch(ctx: PreviewToolContext, grant: ChatGrant): ToolHandler {
  return async (raw) => {
    const parsed = binding.safeParse(raw)
    const { userId, teamId, sessionId } = ctx

    if (!parsed.success || parsed.data.runtime !== grant.runtime) return denied()

    try {
      const turn = await searchTurn(ctx, grant)

      if (!turn) return denied()
      const { bot, messageId, channel, active } = turn
      const { model, connection, revision } = parsed.data
      const request = await requestPost(channel, userId, messageId)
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
        { $set: { publicSearchClaimed: true, publicSearchClaimedTurn: grant.turn } },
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
    } catch {
      return denied()
    }
  }
}
