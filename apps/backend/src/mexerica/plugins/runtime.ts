// Modified by Guilherme Vasques Ltda for Mexerica. See NOTICE.
import { config } from '@/config'
import { agentMessages, getConversationBySessionId } from '@/lib/agent/db'
import { ownerBotChat } from '@/lib/agent/decision-channel-reply'
import { liveChannels } from '@/lib/agent/live-channels'
import { systemSender } from '@/lib/agent/message-system-sender'
import { activeRunForSession } from '@/lib/agent/run-admission'
import { getTeamMembership } from '@/lib/identity'
import { botOfConversation } from '@/mexerica/bot-storage/bots'
import { internalBot } from '@/mexerica/drive/turn-audience'

import { botAudience } from './audience'
import { missing, providers } from './contract'
import { paradev, t3 } from './mcp'
import { capy, cloudroom, cursor, devin } from './rest'
import { delegationOverlay } from './platform/delegation-overlay'
import { allowed } from './service'
import { mongoStore } from './store'

import type { Audience, Scope } from './contract'
import type { Services } from './service'
import type { PreviewToolContext } from '@/lib/claude-code-preview/preview-tool-context'

async function identify({ teamId, userId }: Scope, sessionId: string): Promise<Audience> {
  const bot = await botOfConversation(sessionId, teamId)

  if (!bot || bot.userId !== userId) throw missing()
  const chat = bot.sessionId === sessionId ? await ownerBotChat(bot.sessionId, userId) : sessionId

  if (!(await internalBot(bot, chat)) || !(await getTeamMembership(userId, teamId))) throw missing()

  return { teamId, userId, botId: bot.sessionId, sessionId: chat ?? sessionId }
}

async function notify(who: Audience, id: string, text: string) {
  const { teamId, userId, botId, sessionId } = who
  const bot = await getConversationBySessionId(botId)

  if (!bot || bot.teamId !== teamId || bot.userId !== userId || bot.archivedAt) throw missing()
  const { startConversationTurn } = await import('@/lib/agent/conversation-turn')
  const { run } = await startConversationTurn(
    {
      userId,
      teamId,
      targetSessionId: botId,
      messageId: `plugins-${id}`,
      locale: bot.metadata?.locale ?? 'pt-BR',
      ...(sessionId !== botId ? { speaksIn: sessionId } : {}),
    },
    bot,
    sessionId !== botId && id.endsWith('-done')
      ? `${text} Use channel_post apenas no chat privado ${sessionId} para entregar o resumo.`
      : text,
    'agent.resource',
    systemSender('mexerica:plugins', 'Mexerica Plugins'),
  )

  void run.catch(() => {
    console.warn('[plugins] notification unavailable')
  })
}

export const services: Services = {
  store: mongoStore,
  adapters: { capy, devin, cursor, paradev, t3, cloudroom },
  identify,
  notify,
  audience: botAudience,
  overlay: delegationOverlay,
  available({ teamId }) {
    const { teams, disabled } = config.codingPlugins

    if (!config.byos.linear.encryptionKey || (teams.length && !teams.includes(teamId))) return []

    return providers.filter((p) => !disabled.includes(p))
  },
}

export async function codingProviders(scope: Scope, botId: string) {
  if (!services.available(scope).length) return []

  return (await allowed(services, scope, botId)).map((c) => c.target.provider)
}

// Channel posts wake a bot with origin "trigger" too. Check the actual claim and the private
// channel instead of trusting an origin flag or an id suggested by a model.
export function attestedDirect(
  ownerRequestId: string | undefined,
  stamp: { messageId: string; channelId?: string; streamId: string } | undefined,
  streamId: string,
) {
  return Boolean(
    ownerRequestId &&
    stamp?.messageId === ownerRequestId &&
    !stamp.channelId &&
    stamp.streamId === streamId,
  )
}

export async function activeAudience(ctx: PreviewToolContext) {
  const { sessionId, turnKey, turnOrigin, userId, teamId } = ctx

  if (
    !turnKey ||
    !turnOrigin ||
    ctx.bergaRole === 'leader' ||
    ctx.slackThread ||
    (ctx.conversationOwnerUserId ?? userId) !== userId
  )
    throw missing()
  const [doc, run] = await Promise.all([
    getConversationBySessionId(sessionId),
    activeRunForSession(userId, sessionId),
  ])

  if (
    !run ||
    run.actorUserId !== userId ||
    doc?.claudeCodePreviewContext?.activeTurnKey !== turnKey ||
    doc.claudeCodePreviewContext.activeTurnOrigin !== turnOrigin
  )
    throw missing()
  const channels = await liveChannels(userId, run)
  const source = doc.claudeCodePreviewContext

  if (doc.parentSessionId || doc.delegation || source.activeScheduledTriggerId) throw missing()
  if (!channels || channels.length > 1) throw missing()
  if (
    !run.streamId ||
    (turnOrigin === 'user' &&
      !attestedDirect(source.ownerRequestId, source.notebookSource, run.streamId))
  )
    throw missing()
  const wake =
    turnOrigin === 'trigger' && source.pluginWake?.streamId === run.streamId
      ? source.pluginWake.messageId
      : undefined

  if (turnOrigin === 'trigger' && !wake) {
    const stamp = source.notebookSource

    if (!channels[0] || stamp?.channelId !== channels[0] || stamp.streamId !== run.streamId)
      throw missing()
    const post = await agentMessages().findOne(
      {
        sessionId: channels[0],
        userId,
        messageId: stamp.messageId,
        signedInPostId: stamp.messageId,
        role: 'user',
        'metadata.source': 'nuphos',
        'metadata.sender.type': 'user',
        'metadata.sender.id': userId,
        'metadata.cliTokenId': { $exists: false },
        'metadata.unattested': { $exists: false },
      },
      { projection: { _id: 1 } },
    )

    if (!post) throw missing()
  }
  if (turnOrigin === 'user' && channels.length) throw missing()
  const who = await identify({ teamId, userId }, channels[0] ?? sessionId)

  if (sessionId !== who.botId && sessionId !== who.sessionId) throw missing()

  return wake ? { ...who, wake } : who
}
