// Bringing a teammate's public Bot into a chat (MEP-207): only a person does, in an app that first
// says that the Bot's owner can read the chat while the Bot is in it.
import { ownsChannelAgent } from '@/lib/agent/db/channels'
import { teamDirectory } from '@/lib/agent/team-directory'
import { AppError } from '@/lib/errors'

import { isAgentCaller } from '../berga/guard'

import type { AuthVariables } from '@/middleware/auth'
import type { Context } from 'hono'

type Caller = Context<{ Variables: AuthVariables }>

/** The team's people and Bots; teammates' Bots only for an app that says it shows the notice. */
export async function appDirectory(c: Caller, teamId: string) {
  const viewerId = c.get('userId')
  const members = await teamDirectory(teamId, viewerId, c.req.query('q') ?? '')

  if (c.req.query('guests') === '1') return members

  return members.map((member) => (member.id === viewerId ? member : { ...member, bots: [] }))
}

/** Refuses a teammate's Bot unless a person asks for it, after the notice. */
export async function assertGuestNoticed(
  c: Caller,
  agentSessionId: string,
  teamId: string,
  noticed: unknown,
) {
  if (await ownsChannelAgent(agentSessionId, c.get('userId'), teamId)) return
  if (noticed === true && !isAgentCaller(c)) return
  throw new AppError(
    409,
    'guest_notice_required',
    'To add a teammate’s Bot, update the Mexerica app on your computer and add it there.',
  )
}
