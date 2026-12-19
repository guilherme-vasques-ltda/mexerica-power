// Mexerica (MEP-901): which bot may still touch a card, kept apart from the card locks in
// slack-decision-sync.ts so lib/agent/db can take those locks without loading installations.
import { logError, logEvent } from '@/lib/observability'
import { getSlackChannelMapping } from '@/lib/slack/agent-bot'
import { resolveSlackBotForWorkspace } from '@/lib/slack/installations'

import { isExplicitSlackAccessRefusal, isTransientSlackUpdateError } from './slack-decision-errors'
import { noteCardProgress } from './slack-decision-sync'

import type { SlackCardLeaseGuard } from './slack-decision-lock'
import type { ResolvedSlackBot } from './slack-decision-sync'
import type { InteractionRepliers } from '@/lib/slack/interaction-replies'

export async function hasActiveSlackTeamAccess(args: {
  botNuphosTeamId: string
  slackWorkspaceId: string
  slackChannelId: string
  threadTeamId: string
  conversationTeamId?: string
}): Promise<boolean> {
  if (args.conversationTeamId && args.conversationTeamId !== args.threadTeamId) return false
  if (args.botNuphosTeamId === args.threadTeamId) return true
  const grant = await getSlackChannelMapping(args.slackWorkspaceId, args.slackChannelId)

  return grant !== null && (grant.enabled as unknown) === true && grant.teamId === args.threadTeamId
}

export async function resolveVerifiedBotForTarget(args: {
  workspaceId: string
  channel: string
  teamId?: string
  conversationTeamId?: string
  botCache?: Map<string, ResolvedSlackBot | null>
}): Promise<ResolvedSlackBot | null> {
  if (!args.teamId) return null
  let bot = args.botCache?.get(args.workspaceId)

  if (bot === undefined) {
    const resolved = await resolveSlackBotForWorkspace(args.workspaceId)

    bot = resolved ? { botToken: resolved.botToken, nuphosTeamId: resolved.nuphosTeamId } : null
    args.botCache?.set(args.workspaceId, bot)
  }
  if (!bot) return null
  const allowed = await hasActiveSlackTeamAccess({
    botNuphosTeamId: bot.nuphosTeamId,
    slackWorkspaceId: args.workspaceId,
    slackChannelId: args.channel,
    threadTeamId: args.teamId,
    conversationTeamId: args.conversationTeamId,
  })

  return allowed ? bot : null
}

export async function tryClickedResponseUrlFallback(args: {
  error: unknown
  lease: SlackCardLeaseGuard
  slackWorkspaceId: string
  channel: string
  teamId: string
  conversationTeamId: string
  requestId: string
  key: string
  fallbackText: string
  blocks: unknown[]
  repliers: InteractionRepliers
}): Promise<'sent' | 'revoked' | 'retry' | 'skip'> {
  if (args.lease.isLost()) return 'retry'
  if (isExplicitSlackAccessRefusal(args.error) || !isTransientSlackUpdateError(args.error)) {
    return 'skip'
  }
  const verifiedBot = await resolveVerifiedBotForTarget({
    workspaceId: args.slackWorkspaceId,
    channel: args.channel,
    teamId: args.teamId,
    conversationTeamId: args.conversationTeamId,
  })

  if (!verifiedBot?.botToken) {
    logEvent('warn', 'slack.decision.response_url_access_revoked', {
      request_id: args.requestId,
      slack_workspace_id: args.slackWorkspaceId,
      slack_channel_id: args.channel,
      team_id: args.teamId,
    })

    return 'revoked'
  }
  if (!(await args.lease.verifyLease()) || args.lease.isLost()) return 'retry'
  try {
    await args.repliers.reply({
      replace_original: true,
      text: args.fallbackText,
      blocks: args.blocks,
    })
  } catch (replyError) {
    logError('slack.decision.response_url_fallback_error', replyError, {
      request_id: args.requestId,
      slack_workspace_id: args.slackWorkspaceId,
      slack_channel_id: args.channel,
    })

    return 'retry'
  }
  if (args.lease.isLost()) return 'retry'
  noteCardProgress(args.key, { closed: true })

  return 'sent'
}
