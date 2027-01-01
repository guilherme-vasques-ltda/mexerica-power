// Bringing a teammate's public Bot into a chat (MEP-207): only a person does, in an app that first
// says that the Bot's owner can read the chat while the Bot is in it.
import { ownsChannelAgent } from '@/lib/agent/db/channels'
import { teamDirectory } from '@/lib/agent/team-directory'
import { AppError } from '@/lib/errors'

import { isAgentCaller } from '../berga/guard'
import { withBotRoles } from '../channels/role'
import { ERROR_COPY } from '../error-copy'

import type { AgentCaller } from '../berga/guard'

/**
 * The team's people and Bots; teammates' Bots only for an app that says it shows the notice, and
 * the Bots' roles only for a signed-in person.
 */
export async function appDirectory(
  viewerId: string,
  teamId: string,
  query: { q?: string; guests?: string },
  person: boolean,
) {
  const listed = await teamDirectory(teamId, viewerId, query.q ?? '')
  const members = person ? await withBotRoles(listed) : listed

  if (query.guests === '1') return members

  return members.map((member) => (member.id === viewerId ? member : { ...member, bots: [] }))
}

/** Refuses a teammate's Bot unless a person asks for it, after the notice. */
export async function assertGuestNoticed(
  c: AgentCaller,
  agentSessionId: string,
  teamId: string,
  noticed: unknown,
) {
  if (await ownsChannelAgent(agentSessionId, c.get('userId'), teamId)) return
  if (noticed === true && !isAgentCaller(c)) return
  throw new AppError(409, 'guest_notice_required', ERROR_COPY.guest_notice_required!.en)
}
