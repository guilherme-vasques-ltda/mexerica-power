import { isLiveBotOf } from '@/lib/agent/db/read-state'
import { parseLocalRuntimeId } from '@/lib/agent/devices/local-runtime/address'
import { owner } from '@/lib/claude-code-preview/preview-tools/channel-members'
import { toolError, toolResult } from '@/lib/mcp/protocol'

import { ENGINE } from './report'
import { workspaceAvailable, workspaceBot, workspaceStamp } from './workspace-authorization'
import { validWorkspace } from './workspace-offer'

import type { PreviewToolContext } from '@/lib/claude-code-preview/preview-tool-context'
import type { ToolHandler } from '@/lib/mcp/protocol'
import type { ChatGrant } from './actions'

// Called only after the route verifies the signed actor, team, session and revocation.
export function checkTurn(ctx: PreviewToolContext, grant: ChatGrant): ToolHandler {
  const denied = () => toolError('This turn is unavailable.')

  return async (args) => {
    const offer = grant.workspace

    if (args.runtimeId !== grant.runtime || !grant.turn) return denied()
    if (offer) {
      if (
        Object.keys(args).length !== 3 ||
        args.hash !== offer.hash ||
        typeof args.action !== 'string' ||
        !offer.tools.includes(args.action)
      )
        return denied()
    } else if (Object.keys(args).length !== 1) return denied()
    const userId = ctx.conversationOwnerUserId ?? ctx.userId
    const ref = parseLocalRuntimeId(grant.runtime)

    if (ref?.provider !== ENGINE || ref.userId !== userId) return denied()
    const binding = {
      userId,
      sessionId: ctx.sessionId,
      teamId: ctx.teamId,
      runtimeId: grant.runtime,
    }

    if (
      offer &&
      (!grant.workspaceStamp ||
        !validWorkspace(ctx, grant) ||
        !(await workspaceAvailable({ ...binding, screen: offer.version === 5 })))
    )
      return denied()
    const bot = await owner(ctx).catch(() => null)

    if (
      !isLiveBotOf(bot, userId, ctx.teamId) ||
      bot.sessionId !== ctx.sessionId ||
      bot.workspace ||
      bot.agentRuntime !== ENGINE ||
      bot.runtimeId !== grant.runtime ||
      bot.claudeCodePreviewContext?.activeTurnKey !== grant.turn
    )
      return denied()

    if (offer) {
      const saved = bot.mexericaEngineWorkspace
      const active = bot.claudeCodePreviewContext

      if (
        !workspaceBot(bot, binding) ||
        (offer.version <= 3 &&
          (bot.public ||
            bot.parentSessionId ||
            bot.external ||
            bot.generalAccess !== 'none' ||
            bot.participantIds?.length ||
            active.ownerRequestId !== ctx.ownerRequestId)) ||
        active.activeTurnOrigin !== 'user' ||
        active.activeScheduledTriggerId ||
        !active.ownerRequestId ||
        !active.engineWorkspaceNonce ||
        saved?.runtimeId !== grant.runtime ||
        saved.folder !== offer.folder ||
        saved.version !== offer.version ||
        workspaceStamp(saved.revision, active.engineWorkspaceNonce) !== grant.workspaceStamp
      )
        return denied()
    }

    return toolResult(
      offer ? { authorized: true, hash: offer.hash, action: args.action } : { authorized: true },
    )
  }
}
