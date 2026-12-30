import { listSkillOrigins, SKILL_ORIGINS_COLLECTION } from '@/lib/agent/skill-store/github/origin'
import { getSkillRecord } from '@/lib/agent/skill-store/metadata'
import {
  skillNameFromObjectKey,
  skillPackageEtags,
  skillPackageExists,
  validateSkillObjectKey,
} from '@/lib/agent/skill-store/service'
import { db } from '@/lib/db'

import { assertSkillsUnarchived } from '../skill-archive/write-guard'

import { skillPacksEnabled } from './flag'
import { locks } from './locks'
import { holdPlainSkills, holdSkills } from './pack-writes'
import { installId, provenance, withoutLocalEdits } from './provenance'

import type { PackOrigin } from './provenance'
import type { SkillOrigin } from '@/lib/agent/skill-store/github/origin'

/** Skills listed at once: each listing reads the skill store. */
const LISTINGS_AT_ONCE = 8

async function mapLimited<T, R>(items: T[], each: (item: T) => Promise<R>): Promise<R[]> {
  const results: R[] = []

  for (let i = 0; i < items.length; i += LISTINGS_AT_ONCE)
    results.push(...(await Promise.all(items.slice(i, i + LISTINGS_AT_ONCE).map(each))))

  return results
}

/**
 * Lists each skill's files once: a skill with none is no longer stored, and the
 * ETags tell whether a pack's skill is still what its install stored.
 */
async function storedWithPacks(
  origins: SkillOrigin[],
  stored: (origin: SkillOrigin, etags: Record<string, string>) => Promise<boolean>,
): Promise<PackOrigin[]> {
  const listed = await mapLimited(origins, async (origin) => {
    const etags = await skillPackageEtags(origin.scope, origin.name)

    return { origin, etags, kept: Object.keys(etags).length > 0 && (await stored(origin, etags)) }
  })
  const kept = listed.filter((entry) => entry.kept)
  const etags = new Map(
    kept.map(({ origin, etags }) => [installId(origin.scope, origin.name), etags]),
  )
  const attached = await provenance.attach(kept.map((entry) => entry.origin))

  return withoutLocalEdits(attached, async (o) => etags.get(installId(o.scope, o.name)) ?? {})
}

/** The same lifecycle check as GitHub installs: a skill deleted and created again is not this origin's. */
async function currentForWatch(origin: SkillOrigin): Promise<boolean> {
  const record = await getSkillRecord(origin.scope, origin.name)
  const createdAt = record?.createdAt

  return !record?.archive?.archived && (!createdAt || createdAt <= origin.installedAt)
}

/** Origins of skills from `repo` at its default branch still stored, across every scope. */
export async function storedOrigins(repo: string): Promise<PackOrigin[]> {
  const origins = await db()
    .collection<SkillOrigin>(SKILL_ORIGINS_COLLECTION)
    .find({ repo, ref: null })
    .toArray()

  return storedWithPacks(origins, currentForWatch)
}

/**
 * Origins of skills installed or linked from GitHub, in every scope, that are still
 * stored and not a pack's own: the pack watch checks those.
 */
export async function storedLinkedOrigins(): Promise<PackOrigin[]> {
  const origins = await db().collection<SkillOrigin>(SKILL_ORIGINS_COLLECTION).find({}).toArray()

  return (await storedWithPacks(origins, currentForWatch)).filter((origin) => !origin.packId)
}

/** Origins whose skill is still stored: deleting a skill keeps its origin record. */
export async function storedScopeOrigins(scope: string): Promise<PackOrigin[]> {
  return storedWithPacks(await listSkillOrigins(scope), async () => true)
}

const deps = {
  origins: storedScopeOrigins,
  locks,
  provenance,
  skillExists: skillPackageExists,
  etags: skillPackageEtags,
}

/**
 * For the plain GitHub install and update on the Skills page: `await using` it
 * before writing. Holds the skills until the write ends, and refuses a pack's.
 */
export async function holdSkillPackSkills(scope: string, names: string[]) {
  const held = skillPacksEnabled()
    ? await holdPlainSkills(scope, names, deps, skillPacksEnabled)
    : await holdSkills(scope, names, { locks })

  try {
    await assertSkillsUnarchived(scope, names)
  } catch (error) {
    await held[Symbol.asyncDispose]()
    throw error
  }

  return held
}

/**
 * For a file edited or deleted on the Skills page (`key`), or a skill deleted
 * (`name`): `await using` it before writing. Holds the skill until the write
 * ends; a skill whose files it changed is local content, no longer the pack's.
 * Deleting the whole skill also clears a pack write abandoned half way.
 */
export const holdLocalSkillEdit = (scope: string, target: { key?: string; name?: string }) => {
  const name =
    target.name ?? (target.key ? skillNameFromObjectKey(validateSkillObjectKey(target.key)) : null)

  if (name && !skillPacksEnabled()) return holdSkills(scope, [name], { locks })

  return holdPlainSkills(scope, name ? [name] : [], deps, skillPacksEnabled, undefined, {
    abandon: Boolean(target.name),
  })
}
