// When an action that can be undone needs no card (MEP-1707). Every condition must hold; what
// cannot be told counts as "ask".
import { credentialSourceOf } from '@/lib/agent/db/credential-source'
import { isBot } from '@/lib/agent/db/access'
import { agentConversations } from '@/lib/agent/db/shared'
import { getSessionBypass } from '@/lib/agent/auto-mode/store'

import { isBergaSession } from '../berga/marker'
import { inSuspectTurn } from '../outside-check/suspect-turn'
import { ownerTurn } from '../personal-areas-tools/gate'
import { heldByVoice } from '../voice/relay/origin'

import { outsideInTurn } from './outside'
import { asksFirst } from './store'

import type { AloneKind } from './kinds'
import type { Actor } from './store'
import type { PreviewToolContext } from '@/lib/claude-code-preview/preview-tool-context'

/**
 * Only in a turn the owner started in their private chat, from an app that can undo it, with
 * nothing from outside read in it; in Berga, or where the person lets actions run on their own.
 * A conversation set to ask first keeps asking.
 */
export async function mayActAlone(
  ctx: PreviewToolContext,
  kind: AloneKind,
  byOwner: (ctx: PreviewToolContext) => Promise<boolean> = ownerTurn,
): Promise<boolean> {
  try {
    const { sessionId, teamId, userId, turnKey } = ctx

    if (ctx.actionUndo !== true || !turnKey || !(await byOwner(ctx))) return false
    if (await asksFirst({ teamId, userId }, kind)) return false
    if ((await heldByVoice(sessionId)) || (await inSuspectTurn(sessionId))) return false
    if (!(await isBergaSession(sessionId)) && !(await getSessionBypass(sessionId, userId)))
      return false

    return !(await outsideInTurn(teamId, turnKey))
  } catch {
    return false
  }
}

/** Whether nobody answered a card for a tool the runtime asks about. */
export async function ranAlone(ctx: PreviewToolContext, kind: AloneKind): Promise<boolean> {
  const { sessionId, teamId, userId } = ctx

  if (await mayActAlone(ctx, kind)) return true

  return (
    (await getSessionBypass(sessionId, userId).catch(() => false)) &&
    !(await asksFirst({ teamId, userId }, kind).catch(() => true))
  )
}

/** Who acts in this turn, as the history names it. */
export async function actorOf(ctx: PreviewToolContext): Promise<Actor> {
  const { sessionId, teamId, userId } = ctx
  const actor = { sessionId, teamId, userId }

  if (await isBergaSession(sessionId)) return { ...actor, botId: 'berga' }
  const source = (await credentialSourceOf(sessionId))?.sessionId ?? sessionId
  const row = await agentConversations().findOne(
    { sessionId: source },
    { projection: { kind: 1, avatar: 1 } },
  )

  return row && isBot(row) ? { ...actor, botId: source } : actor
}
