import { listSkillOrigins, SKILL_ORIGINS_COLLECTION } from '@/lib/agent/skill-store/github/origin'
import { getSkillRecord } from '@/lib/agent/skill-store/metadata'
import {
  skillNameFromObjectKey,
  skillPackageEtags,
  skillPackageExists,
  validateSkillObjectKey,
} from '@/lib/agent/skill-store/service'
import { db } from '@/lib/db'

import { skillPacksEnabled } from './flag'
import { locks } from './locks'
import { holdPlainSkills } from './pack-writes'
import { provenance, withoutLocalEdits } from './provenance'

import type { PackOrigin } from './provenance'
import type { SkillOrigin } from '@/lib/agent/skill-store/github/origin'

/** The same lifecycle check as GitHub installs: a skill deleted and created again is not this origin's. */
async function isStoredOrigin(origin: SkillOrigin): Promise<boolean> {
  if (!(await skillPackageExists(origin.scope, origin.name))) return false
  const createdAt = (await getSkillRecord(origin.scope, origin.name))?.createdAt

  return !createdAt || createdAt <= origin.installedAt
}

const attachUnedited = async (origins: SkillOrigin[]) =>
  withoutLocalEdits(await provenance.attach(origins), (o) => skillPackageEtags(o.scope, o.name))

/** Origins of skills from `repo` at its default branch still stored, across every scope. */
export async function storedOrigins(repo: string): Promise<PackOrigin[]> {
  const origins = await db()
    .collection<SkillOrigin>(SKILL_ORIGINS_COLLECTION)
    .find({ repo, ref: null })
    .toArray()
  const stored = await Promise.all(origins.map(isStoredOrigin))

  return attachUnedited(origins.filter((_, i) => stored[i]))
}

/** Origins whose skill is still stored: deleting a skill keeps its origin record. */
export async function storedScopeOrigins(scope: string): Promise<PackOrigin[]> {
  const origins = await listSkillOrigins(scope)
  const stored = await Promise.all(origins.map((origin) => skillPackageExists(scope, origin.name)))

  return attachUnedited(origins.filter((_, i) => stored[i]))
}

const deps = { origins: storedScopeOrigins, locks, provenance, skillExists: skillPackageExists }

/**
 * For the plain GitHub install and update on the Skills page: `await using` it
 * before writing. Holds the skills until the write ends, and refuses a pack's.
 */
export const holdSkillPackSkills = (scope: string, names: string[]) =>
  holdPlainSkills(scope, names, deps, skillPacksEnabled)

/**
 * For a file edited or deleted on the Skills page (`key`), or a skill deleted
 * (`name`): `await using` it before writing. Holds the skill until the write
 * ends, and makes it local content, no longer the pack's.
 */
export const holdLocalSkillEdit = (scope: string, target: { key?: string; name?: string }) => {
  const name =
    target.name ?? (target.key ? skillNameFromObjectKey(validateSkillObjectKey(target.key)) : null)

  return holdPlainSkills(scope, name ? [name] : [], deps, skillPacksEnabled, undefined, true)
}
