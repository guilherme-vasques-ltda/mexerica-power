import { isLiveBotOf } from '@/lib/agent/db/read-state'
import { parseLocalRuntimeId } from '@/lib/agent/devices/local-runtime/address'
import { owner } from '@/lib/claude-code-preview/preview-tools/channel-members'
import { toolError, toolResult } from '@/lib/mcp/protocol'

import { ENGINE } from './report'

import type { PreviewToolContext } from '@/lib/claude-code-preview/preview-tool-context'
import type { ToolHandler } from '@/lib/mcp/protocol'
import type { ChatGrant } from './actions'

export async function authorizedBot(ctx: PreviewToolContext, grant: ChatGrant) {
  const userId = ctx.conversationOwnerUserId ?? ctx.userId
  const ref = parseLocalRuntimeId(grant.runtime)

  if (!grant.turn || ref?.provider !== ENGINE || ref.userId !== userId) return
  const bot = await owner(ctx).catch(() => null)

  if (
    isLiveBotOf(bot, userId, ctx.teamId) &&
    bot.sessionId === ctx.sessionId &&
    !bot.workspace &&
    bot.agentRuntime === ENGINE &&
    bot.runtimeId === grant.runtime &&
    bot.claudeCodePreviewContext?.activeTurnKey === grant.turn
  )
    return bot
}

export function checkTurn(ctx: PreviewToolContext, grant: ChatGrant): ToolHandler {
  return async (args) =>
    Object.keys(args).length === 1 &&
    args.runtimeId === grant.runtime &&
    (await authorizedBot(ctx, grant))
      ? toolResult({ authorized: true })
      : toolError('This turn is unavailable.')
}
