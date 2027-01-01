// Whether a conversation's connections include the person's own Linear.
import type { AgentCredentialAccess } from '@/lib/agent/db'

type Selection = Partial<
  Pick<AgentCredentialAccess, 'allCredentials' | 'personalCredentialIds' | 'teamIdentity'>
>

/**
 * "All" takes in a Linear connected with a key too, which the list it is filled in from, of accounts
 * connected by signing in, does not name. A selection that cannot be read includes nothing.
 */
export function selectsOwnLinear(selection: Selection | null | undefined) {
  const { allCredentials, personalCredentialIds: ids, teamIdentity } = selection ?? {}

  if (teamIdentity != null && (!Array.isArray(teamIdentity) || teamIdentity.includes('linear')))
    return false

  return allCredentials === true || ids == null || (Array.isArray(ids) && ids.includes('linear'))
}
