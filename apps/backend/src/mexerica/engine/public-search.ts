import { isDeepStrictEqual } from 'node:util'

import { z } from 'zod'

import { config } from '@/config'
import { isLiveBotOf } from '@/lib/agent/db/read-state'
import { agentConversations, agentMessages } from '@/lib/agent/db/shared'
import { ownerBotChat } from '@/lib/agent/decision-channel-reply'
import { liveChannels } from '@/lib/agent/live-channels'
import { activeRunForSession } from '@/lib/agent/run-admission'
import { requireRuntimeInstance } from '@/lib/claude-code-preview/runtime-catalog'
import { storedPick } from '@/lib/claude-code-preview/session-config-options'
import { toolError, toolResult } from '@/lib/mcp/protocol'

import { requireEmbedded } from './choice'
import { consentedSearch, publicSearchUnavailable, quotedSearch } from './public-search-policy'
import { ENGINE } from './report'

import type { ChatGrant } from './actions'
import type { SearchConsent } from './public-search-policy'
import type { AgentConversation } from '@/lib/agent/db/shared'
import type { PreviewToolContext } from '@/lib/claude-code-preview/preview-tool-context'
import type { ToolHandler } from '@/lib/mcp/protocol'
import type { AuthVariables } from '@/middleware/auth'
import type { Context } from 'hono'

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

async function offer(
  bot: AgentConversation,
  teamId: string,
  limit: number,
): Promise<SearchConsent | undefined> {
  const policy = config.mexericaWebsearch
  const blocked = validDomains.safeParse(policy.blockedDomains)
  const runtime = bot.runtimeId

  if (!policy.enabled || !blocked.success || policy.allowedDomains.length || !runtime) return
  const target = await requireRuntimeInstance(teamId, runtime, bot.userId)
  const profile = requireEmbedded(target, bot.userId)
  const model = storedPick(bot.claudeCodePreview).model ?? profile.model
  const revision = profile.publicSearchRevision

  if (
    profile.kind !== 'card' ||
    profile.sourceInstanceId ||
    !model ||
    !revision ||
    !target.local?.instanceId ||
    !(profile.models ?? [profile.model]).includes(model)
  )
    return

  const maxCostMicros = Math.min(limit, Math.floor(policy.turnCapUsd * 1_000_000))
  const quote = quotedSearch(
    process.env.MEXERICA_ANTHROPIC_SEARCH_QUOTES,
    model,
    maxCostMicros,
    Date.now(),
  )

  if (!quote) return

  return {
    runtime,
    connection: target.local.instanceId,
    model,
    revision,
    priceRevision: quote.revision,
    reservedCostMicros: quote.maxRequestCostMicros,
    maxCostMicros,
    blockedDomains: Array.from(new Set(blocked.data)).sort((a, b) => a.localeCompare(b, 'en')),
    expiresAt: Date.parse(quote.expiresAt),
  }
}

export async function admitPublicSearch(
  channel: AgentConversation,
  request: {
    userId: string
    teamId: string
    text: string
    signedIn: boolean
    plain: boolean
  },
) {
  const { userId, teamId, text, signedIn, plain } = request
  const sessionId = channel.agentSessionIds?.length === 1 ? channel.agentSessionIds[0] : undefined

  if (!/^\/web(?:\s|$)/u.test(text) || !sessionId) return
  const bot = await agentConversations().findOne({ sessionId, teamId })

  if (bot?.agentRuntime !== ENGINE) return
  const search = consentedSearch([{ type: 'text', text }])

  if (
    !signedIn ||
    !plain ||
    !search ||
    !isLiveBotOf(bot, userId, teamId) ||
    bot.workspace ||
    channel.userId !== userId ||
    (await ownerBotChat(sessionId, userId)) !== channel.sessionId
  )
    throw publicSearchUnavailable()
  const approved = await offer(bot, teamId, search.maxCostMicros).catch(() => undefined)

  if (!approved) throw publicSearchUnavailable()

  return approved
}

export async function channelSearchConsent(
  c: Context<{ Variables: AuthVariables }>,
  channel: AgentConversation,
  teamId: string,
  text: string,
  { upload, replyTo, mentions }: Record<string, unknown>,
) {
  const publicSearch = await admitPublicSearch(channel, {
    userId: c.get('userId'),
    teamId,
    text,
    signedIn: Boolean(c.get('sessionId') && !c.get('cliToken') && !c.get('agentRun')),
    plain:
      upload === undefined &&
      replyTo === undefined &&
      (mentions === undefined || (Array.isArray(mentions) && mentions.length === 0)),
  })

  return publicSearch ? { publicSearch } : {}
}

function liveBot(bot: AgentConversation | null, userId: string, teamId: string, turn: string) {
  return (
    isLiveBotOf(bot, userId, teamId) &&
    bot.agentRuntime === ENGINE &&
    !bot.workspace &&
    !bot.external &&
    !bot.webhookId &&
    !bot.delegation &&
    !bot.parentSessionId &&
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
  const consent = post && consentedSearch(post.parts)

  return post?._id && consent && post.publicSearchConsent
    ? { id: post._id, ...consent, approved: post.publicSearchConsent }
    : undefined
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
      const current = request && (await offer(bot, teamId, request.maxCostMicros))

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
        reservedCostMicros: current.reservedCostMicros,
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
