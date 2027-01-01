// A Bot woken by its owner's own post, typed in the signed-in app in their
// private chat with it, runs as a channel trigger. For memory that turn is
// still the owner's: the server stamped that exact post (signedInPostId) and
// the notebook grant verifies it against the live run. Group chats,
// delegations, schedules, Slack and guests never get a Bot grant here.
import { turnGrant } from '@/mexerica/notebooks/turn'

import type { PreviewToolContext } from '@/lib/claude-code-preview/preview-tool-context'

export async function ownerDmTurn(
  ctx: PreviewToolContext,
  grant: typeof turnGrant = turnGrant,
): Promise<boolean> {
  if (ctx.turnOrigin !== 'trigger' || !ctx.turnKey || ctx.bergaRole === 'leader') return false
  const g = await grant(ctx).catch(() => null)

  return Boolean(
    g?.scope === 'bot' &&
    g.owner &&
    g.userId === ctx.userId &&
    g.teamId === ctx.teamId &&
    g.sessionId === ctx.sessionId &&
    g.source &&
    g.source.sessionId !== ctx.sessionId &&
    g.source.turnKey === ctx.turnKey,
  )
}
