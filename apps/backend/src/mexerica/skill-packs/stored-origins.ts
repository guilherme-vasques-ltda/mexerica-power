import { listSkillOrigins, SKILL_ORIGINS_COLLECTION } from '@/lib/agent/skill-store/github/origin'
import { getSkillRecord } from '@/lib/agent/skill-store/metadata'
import { skillPackageExists } from '@/lib/agent/skill-store/service'
import { db } from '@/lib/db'

import type { SkillOrigin } from '@/lib/agent/skill-store/github/origin'

/** The same lifecycle check as GitHub installs: a skill deleted and created again is not this origin's. */
async function isStoredOrigin(origin: SkillOrigin): Promise<boolean> {
  if (!(await skillPackageExists(origin.scope, origin.name))) return false
  const createdAt = (await getSkillRecord(origin.scope, origin.name))?.createdAt

  return !createdAt || createdAt <= origin.installedAt
}

/** Origins of skills from `repo` at its default branch still stored, across every scope. */
export async function storedOrigins(repo: string): Promise<SkillOrigin[]> {
  const origins = await db()
    .collection<SkillOrigin>(SKILL_ORIGINS_COLLECTION)
    .find({ repo, ref: null })
    .toArray()
  const stored = await Promise.all(origins.map(isStoredOrigin))

  return origins.filter((_, i) => stored[i])
}

/** Origins whose skill is still stored: deleting a skill keeps its origin record. */
export async function storedScopeOrigins(scope: string): Promise<SkillOrigin[]> {
  const origins = await listSkillOrigins(scope)
  const stored = await Promise.all(origins.map((origin) => skillPackageExists(scope, origin.name)))

  return origins.filter((_, i) => stored[i])
}
