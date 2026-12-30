// Scope and gates shared by the skill pack and skill link routes: a request names
// the team's skills or the member's own with ?scope, and writes come only from the app.
import { personalSkillsScope, teamSkillsScope } from '@/lib/agent/skill-store/service'
import { AppError } from '@/lib/errors'
import { getTeamMembership } from '@/lib/identity'
import { parseObjectId } from '@/lib/objectid'
import { requireTeamRole } from '@/middleware/auth'

import type { NuphosTeamRole } from '@/lib/identity'
import type { TeamAuthVariables } from '@/middleware/auth'
import type { Context, MiddlewareHandler } from 'hono'

export type ScopeVariables = TeamAuthVariables & { requestId?: string }
export type ScopeContext = Context<{ Variables: ScopeVariables }>

export function isPersonal(c: ScopeContext): boolean {
  const scope = c.req.query('scope')

  if (scope !== undefined && scope !== 'team' && scope !== 'personal')
    throw new AppError(400, 'invalid_input', 'scope must be team or personal')

  return scope === 'personal'
}

export function scopeOf(c: ScopeContext): string {
  const teamId = parseObjectId(c.get('teamId'), 'teamId').toHexString()

  return isPersonal(c)
    ? personalSkillsScope(teamId, parseObjectId(c.get('userId'), 'userId').toHexString())
    : teamSkillsScope(teamId)
}

/** The same gates as team skills: team writes are role-gated, personal skills are the member's own. */
export function requireRole(
  ...allowed: NuphosTeamRole[]
): MiddlewareHandler<{ Variables: ScopeVariables }> {
  const teamGate = requireTeamRole(...allowed)

  return (c, next) => (isPersonal(c) ? next() : teamGate(c, next))
}

/** The gate above, read again before what a download brought is saved. */
export async function confirmSkillEditor(c: ScopeContext) {
  const role = (await getTeamMembership(c.get('userId'), c.get('teamId')))?.role

  if (!role || (!isPersonal(c) && role === 'VIEWER'))
    throw new AppError(403, 'forbidden', 'Your access to this team changed')
}

/** A person signed in to the app: not a CLI token, a Bot or a task acting for them. */
export const requireTeamAdmin = requireTeamRole('ADMINISTRATOR')

export const isAppSession = (c: ScopeContext) =>
  !!c.get('sessionId') && !c.get('cliToken') && !c.get('agentRun')

/**
 * Changing skills is a person's choice in the app: a CLI token or an agent run is
 * refused, as for connections and Bot permissions.
 */
export function appSessionGate(what: string): MiddlewareHandler<{ Variables: ScopeVariables }> {
  return async (c, next) => {
    if (!isAppSession(c))
      throw new AppError(403, 'session_required', `Sign in to the app to manage ${what}`)
    await next()
  }
}
