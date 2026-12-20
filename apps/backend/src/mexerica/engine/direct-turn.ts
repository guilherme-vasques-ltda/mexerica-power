import { generalAccessOf } from '@/lib/agent/db/access'
import { liveChannels } from '@/lib/agent/live-channels'
import { activeRunForSession } from '@/lib/agent/run-admission'
import { externalLinks, internal } from '@/mexerica/internal-audience'

import { authorizedBot } from './turn-check'

import type { PreviewToolContext } from '@/lib/claude-code-preview/preview-tool-context'
import type { ChatGrant } from './actions'

export async function ownDirectTurn(ctx: PreviewToolContext, grant: ChatGrant): Promise<boolean> {
  if (
    ctx.bergaRole !== 'specialist' ||
    (ctx.conversationOwnerUserId ?? ctx.userId) !== ctx.userId ||
    ctx.turnOrigin !== 'user' ||
    ctx.callerTurnOrigin !== 'user' ||
    ctx.turnHuman !== true ||
    ctx.callerTurnKey !== grant.turn ||
    ctx.turnKey !== grant.turn ||
    ctx.slackThread ||
    grant.channels.length !== 0
  )
    return false

  try {
    const bot = await authorizedBot(ctx, grant)
    const turn = bot?.claudeCodePreviewContext
    const source = turn?.notebookSource

    if (
      !bot ||
      bot.parentSessionId ||
      bot.delegation ||
      bot.group ||
      bot.external ||
      bot.public ||
      bot.participantIds?.some((id) => id !== ctx.userId) ||
      generalAccessOf(bot) !== 'none' ||
      turn?.activeTurnOrigin !== 'user' ||
      turn.activeTurnHuman !== true ||
      turn.activeScheduledTriggerId ||
      !ctx.ownerRequestId ||
      turn.ownerRequestId !== ctx.ownerRequestId ||
      source?.messageId !== ctx.ownerRequestId ||
      source.channelId
    )
      return false

    const [run, links] = await Promise.all([
      activeRunForSession(ctx.userId, ctx.sessionId),
      externalLinks([ctx.sessionId]),
    ])

    return Boolean(
      run &&
      run.actorUserId === ctx.userId &&
      run.streamId === source.streamId &&
      internal(bot, ctx.teamId, links) &&
      (await liveChannels(ctx.userId, run))?.length === 0,
    )
  } catch {
    return false
  }
}
