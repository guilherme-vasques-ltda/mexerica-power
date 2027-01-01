// The one place an agent's request meets the line around the reserved Bots (MEP-1574). Every way in for
// an agent's credential (a Bot's or an agent's token, a run's token, a conversation's token) passes
// through `asAgent`, which decides who is calling from what the server signed or stored, never from the
// request, and works out once what that caller may not reach. The shared readers and filters of the
// conversations then leave it out by themselves: `conversationAccess`, `readableByFilter`,
// `withTeamScope`, and `withoutHiddenSessions` for a collection that only names a conversation.
import { AppError } from '@/lib/errors'
import { runWithHiddenSessions } from '@/lib/identity/token-team-scope'

import { asAgentRequest } from '../own-request/agent-written'

import { hiddenProjectBots, projectLine, reservedViewFor, teamsOf } from './boundary'
import { namesAny, namesOutside } from './targets'

import type { Context } from 'hono'

// A tool that only reads is asked for by POST too, and each tool checks what it changes.
const TOOLS = /\/mcp(?:-tools)?\/?$/u

const onlyReads = ({ method, path }: Context['req']) =>
  method === 'GET' || method === 'HEAD' || TOOLS.test(path)

export type AgentPrincipal = {
  /** The conversation the credential was made for, or the Bot it is bound to. '' when it names none. */
  observer: string
  userId: string
  /** The one team the credential is for; without it, every team of its person. */
  teamId?: string
}

export async function asAgent(
  c: Pick<Context, 'req'> & { set: (key: 'reservedObserver', value: string) => void },
  { observer, userId, teamId }: AgentPrincipal,
  next: () => Promise<void>,
): Promise<void> {
  c.set('reservedObserver', observer)
  const teamIds = teamId ? [teamId] : await teamsOf(userId)
  const [{ hide, roots }, projectBots, project] = await Promise.all([
    reservedViewFor(teamIds, observer),
    // Mexerica (MEP-1974): nor the own Bot of a project it does not work for. What an agent may only
    // read is out of its reach in a request that changes something, whatever that request names.
    hiddenProjectBots(teamIds, observer, { reading: onlyReads(c.req) }),
    // And a project's Bot, with the work it opened, meets nothing outside its project.
    projectLine(observer),
  ])
  const hidden = new Set([...hide, ...roots, ...projectBots])

  if (hidden.size === 0 && !project) return asAgentRequest(next)
  if ((await namesAny(hidden, c.req)) || (project && (await namesOutside(project, c.req))))
    throw new AppError(404, 'not_found', 'Conversation not found')

  return runWithHiddenSessions(hidden, () => asAgentRequest(next), project ?? undefined)
}
