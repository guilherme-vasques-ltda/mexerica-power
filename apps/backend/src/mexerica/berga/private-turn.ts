import { memoryAudience } from '@/lib/claude-code-preview/preview-tools/memory-audience'
import { getTeamMembership } from '@/lib/identity'

import type { PreviewToolContext } from '@/lib/claude-code-preview/preview-tool-context'

export async function privateTurn(ctx: PreviewToolContext) {
  // The owner's one-to-one Bot channel is a resource event. memoryAudience verifies that channel.
  const ownerChannel = ctx.bergaRole === 'specialist' && ctx.turnOrigin === 'trigger'

  if (
    !ctx.turnKey ||
    (!ownerChannel && ctx.turnOrigin !== 'user') ||
    ctx.slackThread ||
    (ctx.conversationOwnerUserId && ctx.conversationOwnerUserId !== ctx.userId)
  )
    return false

  return (
    (await memoryAudience(ctx)) === 'private' &&
    Boolean(await getTeamMembership(ctx.userId, ctx.teamId))
  )
}
