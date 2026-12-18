// Before the watch updates a skill on its own, under the skill's hold: the
// person who chose "update on its own" must still have chosen it for this
// version, the skill must still be at the commit that was compared, and that
// person must still be allowed to change the skill. Otherwise it waits.
import { SKILL_ORIGINS_COLLECTION } from '@/lib/agent/skill-store/github/origin'
import { db } from '@/lib/db'
import { getTeamMembership } from '@/lib/identity/teams'

import { linkId, modeOf, skillLinks, teamOfScope } from './store'

import type { SkillLink } from './store'
import type { SkillOrigin } from '@/lib/agent/skill-store/github/origin'
import type { NuphosTeamRole } from '@/lib/identity/types'

export type AutoGuardReads = {
  link: (id: string) => Promise<SkillLink | null>
  originCommit: (id: string) => Promise<string | null>
  role: (userId: string, teamId: string) => Promise<NuphosTeamRole | null>
}

const defaultReads: AutoGuardReads = {
  link: (id) => skillLinks().findOne({ _id: id }),
  originCommit: async (id) => {
    const found = await db()
      .collection<SkillOrigin>(SKILL_ORIGINS_COLLECTION)
      .findOne({ _id: id }, { projection: { commitSha: 1 } })

    return found?.commitSha ?? null
  },
  role: async (userId, teamId) => (await getTeamMembership(userId, teamId))?.role ?? null,
}

const TEAM_WRITERS: readonly NuphosTeamRole[] = ['ADMINISTRATOR', 'EDITOR']

/** Who authorizes this automatic update now, or null when it must wait for a person. */
export async function autoUpdateActor(
  origin: Pick<SkillOrigin, 'scope' | 'name' | 'commitSha'>,
  sha: string,
  reads: AutoGuardReads = defaultReads,
): Promise<string | null> {
  const id = linkId(origin.scope, origin.name)
  const [link, commit] = await Promise.all([reads.link(id), reads.originCommit(id)])
  const by = link?.autoBy

  if (modeOf(link) !== 'auto' || !by || link?.skippedCommit === sha) return null
  if (commit !== origin.commitSha) return null
  const teamId = teamOfScope(origin.scope)

  if (!teamId) return null
  const role = await reads.role(by, teamId)

  if (!role) return null
  if (origin.scope === `teams/${teamId}`) return TEAM_WRITERS.includes(role) ? by : null

  return origin.scope === `teams/${teamId}/users/${by}` ? by : null
}
