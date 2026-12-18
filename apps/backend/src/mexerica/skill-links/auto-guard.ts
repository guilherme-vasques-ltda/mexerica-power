// After the download and right before the write, the watch claims the link: the
// claim holds only while the person who chose "update on its own" still has it
// chosen for this version, and while it is held no choice about the link (mode,
// skipped version, link or unlink) can change. Under the claim it checks that the
// skill is still at the commit that was compared and that the person may still
// change it; otherwise the download is dropped. The claim ends with the write, or
// after its lease.
import { SKILL_ORIGINS_COLLECTION } from '@/lib/agent/skill-store/github/origin'
import { db } from '@/lib/db'
import { getTeamMembership } from '@/lib/identity/teams'

import { linkId, notApplying, skillLinks, teamOfScope } from './store'

import type { SkillLink } from './store'
import type { SkillOrigin } from '@/lib/agent/skill-store/github/origin'
import type { NuphosTeamRole } from '@/lib/identity/types'

export const AUTO_CLAIM_MS = 10 * 60 * 1000

export type AutoGuardReads = {
  /** Claims the link for writing `sha`; null when it is not set to auto for it, or is claimed. */
  claim: (id: string, sha: string, now: Date) => Promise<SkillLink | null>
  release: (id: string) => Promise<void>
  originCommit: (id: string) => Promise<string | null>
  role: (userId: string, teamId: string) => Promise<NuphosTeamRole | null>
}

const defaultReads: AutoGuardReads = {
  claim: (id, sha, now) =>
    skillLinks().findOneAndUpdate(
      {
        _id: id,
        mode: 'auto',
        autoBy: { $type: 'string' },
        skippedCommit: { $ne: sha },
        ...notApplying(now),
      },
      { $set: { applyingUntil: new Date(now.getTime() + AUTO_CLAIM_MS) } },
      { returnDocument: 'after' },
    ),
  release: async (id) => {
    await skillLinks().updateOne({ _id: id }, { $unset: { applyingUntil: '' } })
  },
  originCommit: async (id) => {
    const found = await db()
      .collection<SkillOrigin>(SKILL_ORIGINS_COLLECTION)
      .findOne({ _id: id }, { projection: { commitSha: 1 } })

    return found?.commitSha ?? null
  },
  role: async (userId, teamId) => (await getTeamMembership(userId, teamId))?.role ?? null,
}

const TEAM_WRITERS: readonly NuphosTeamRole[] = ['ADMINISTRATOR', 'EDITOR']

async function allowed(
  origin: Pick<SkillOrigin, 'scope' | 'name' | 'commitSha'>,
  by: string,
  reads: AutoGuardReads,
): Promise<boolean> {
  if ((await reads.originCommit(linkId(origin.scope, origin.name))) !== origin.commitSha)
    return false
  const teamId = teamOfScope(origin.scope)
  const role = teamId ? await reads.role(by, teamId) : null

  if (!teamId || !role) return false
  if (origin.scope === `teams/${teamId}`) return TEAM_WRITERS.includes(role)

  return origin.scope === `teams/${teamId}/users/${by}`
}

export type AutoClaim = { actor: string; [Symbol.asyncDispose]: () => Promise<void> }

/** The claim for this automatic update, naming who authorizes it; null when it must wait for a person. */
export async function claimAutoUpdate(
  origin: Pick<SkillOrigin, 'scope' | 'name' | 'commitSha'>,
  sha: string,
  reads: AutoGuardReads = defaultReads,
  now = new Date(),
): Promise<AutoClaim | null> {
  const id = linkId(origin.scope, origin.name)
  const by = (await reads.claim(id, sha, now))?.autoBy

  if (!by) return null
  const release = () => reads.release(id)

  try {
    if (!(await allowed(origin, by, reads))) {
      await release()

      return null
    }
  } catch (error) {
    await release()
    throw error
  }

  return { actor: by, [Symbol.asyncDispose]: release }
}
