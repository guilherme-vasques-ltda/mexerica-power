// Modified by Guilherme Vasques Ltda for Mexerica. See NOTICE.
import { api } from '../../../api'

import type { AtlasTeam } from '../../../types'

/**
 * The workspace onboarding happens in: the first one this account owns, or
 * "My workspace" when it has none. Creating that team is what starts the free
 * computer; this never orders a Box itself.
 */
export async function resolveOwnTeam(
  createWorkspace: (name: string) => Promise<AtlasTeam>,
): Promise<string> {
  const owned = (await api.atlasListTeams()).find((team) => team.isOwner)

  return owned ? owned.id : (await createWorkspace('My workspace')).id
}
