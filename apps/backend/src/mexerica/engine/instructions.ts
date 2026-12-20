import { config } from '@/config'
import { loadInstructionsBlock } from '@/lib/instructions/prompt'
import { agentCorePrompt } from '@/mexerica/agent-prompt'
import { turnGrant } from '@/mexerica/notebooks/turn'

import { ENGINE } from './report'

import type { PreviewToolContext } from '@/lib/claude-code-preview/preview-tool-context'

/** The chat marker the Desktop reads, then the Mexerica core and this conversation's instructions. */
export async function enginePrompt(args: { teamId: string; userId: string; sessionId: string }) {
  const block = await loadInstructionsBlock(args.teamId, args.userId, args.sessionId)

  return `[Mexerica chat v1]\n${[agentCorePrompt(), block].filter(Boolean).join('\n\n')}`
}

// Bot DMs arrive as triggers. Reuse the signed-in post, audience and live stream checks
// at BOTH proposal creation and card issuance, without changing the turn's origin.
export async function mayProposeInstructions(
  ctx: PreviewToolContext & { engineChannelId?: string },
  setting: unknown,
  botId: string,
) {
  if (
    !config.mexericaEngineEnabled ||
    ctx.agentRuntime !== ENGINE ||
    ctx.turnOrigin !== 'trigger' ||
    !ctx.engineChannelId ||
    !ctx.turnKey ||
    ctx.bergaRole ||
    setting !== 'bot.instructions' ||
    botId !== ctx.sessionId ||
    (ctx.conversationOwnerUserId ?? ctx.userId) !== ctx.userId
  )
    return false
  const grant = await turnGrant(ctx).catch(() => undefined)

  return (
    grant?.scope === 'bot' &&
    grant.owner &&
    grant.canWrite &&
    grant.userId === ctx.userId &&
    grant.teamId === ctx.teamId &&
    grant.sessionId === ctx.sessionId &&
    grant.source?.sessionId === ctx.engineChannelId &&
    grant.source.turnKey === ctx.turnKey
  )
}
