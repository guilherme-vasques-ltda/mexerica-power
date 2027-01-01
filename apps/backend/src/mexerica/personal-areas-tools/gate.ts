// Who may use the personal areas through a tool: only the person, in their own private chat,
// for what they asked themselves. Checked when the tools are listed and again on every call.
import { config } from '@/config'
import { isStaleTurnBoundContext } from '@/lib/claude-code-preview/preview-tool-context-resolve'
import { memoryAudience } from '@/lib/claude-code-preview/preview-tools/memory-audience'
import { getTeamMembership } from '@/lib/identity'
import { postedInOwnChat } from '@/mexerica/own-bot-turn'
import { projectBotOfSession } from '@/mexerica/projects/bot-wall'

import type { PreviewToolContext } from '@/lib/claude-code-preview/preview-tool-context'

export type PersonalArea = 'tasks' | 'people' | 'notes'
export type Owner = { server: string; teamId: string; userId: string }

const AREA_CONFIG = {
  tasks: () => config.mexericaPersonalTasks,
  people: () => config.mexericaPersonalPeople,
  notes: () => config.mexericaPersonalNotes,
} as const

/** The same switch the area's own routes use: the server flag and its pilot list. */
export function areaOn(owner: Owner, area: PersonalArea): boolean {
  const { enabled, pilot } = AREA_CONFIG[area]()

  return (
    Boolean(config.auth.jwtSecret) &&
    enabled &&
    (pilot.size === 0 || pilot.has(`${owner.teamId}:${owner.userId}`))
  )
}

export function ownerOf(ctx: PreviewToolContext): Owner {
  return { teamId: ctx.teamId, userId: ctx.userId, server: config.auth.publicBaseUrl }
}

/** A direct message from the person in their private chat: never a group, Slack, a schedule or a wake. */
export async function ownerTurn(ctx: PreviewToolContext): Promise<boolean> {
  if (
    !ctx.turnKey ||
    isStaleTurnBoundContext(ctx, { requireActiveTurn: true }) ||
    ctx.turnOrigin !== 'user' ||
    ctx.turnHuman !== true ||
    ctx.slackThread ||
    (ctx.conversationOwnerUserId ?? ctx.userId) !== ctx.userId
  )
    return false

  return reachesOwnAreas(ctx)
}

/** What holds however the person spoke: their own private audience, still in the team. */
async function reachesOwnAreas(ctx: PreviewToolContext): Promise<boolean> {
  return (
    // A project's Bot, and what it opened, work without the person's own areas (MEP-1974).
    !(await projectBotOfSession(ctx.sessionId)) &&
    (await memoryAudience(ctx)) === 'private' &&
    Boolean(await getTeamMembership(ctx.userId, ctx.teamId))
  )
}

/**
 * Who may use the areas' tools: the turn above, or the person's post in their one private chat with
 * a Bot, which wakes it as a trigger. Acting without a card still asks `ownerTurn`.
 */
export async function areaTurn(ctx: PreviewToolContext): Promise<boolean> {
  if (await ownerTurn(ctx)) return true

  return ctx.bergaRole !== 'leader' && (await postedInOwnChat(ctx)) && (await reachesOwnAreas(ctx))
}
