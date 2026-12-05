// Which skills a skill pack installed, and at which commit. Only the pack routes
// write it, after the install or update the person reviewed; a skill counts as
// the pack's while its origin still sits on that commit. The plain GitHub routes
// on the Skills page refuse to install or update over such a skill.
import { normalizeSkillScope } from '@/lib/agent/skill-store/scope'
import { db } from '@/lib/db'
import { AppError } from '@/lib/errors'

import { skillPacksEnabled } from './flag'

import type { SkillOrigin } from '@/lib/agent/skill-store/github/origin'

type PackInstall = {
  _id: string
  scope: string
  name: string
  packId: string
  commitSha: string
  recordedAt: Date
}

/** An origin, with the pack that installed it when that install is still what is stored. */
export type PackOrigin = SkillOrigin & { packId?: string }

const packInstalls = () => db().collection<PackInstall>('mexerica_skill_pack_installs')

export const installId = (scope: string, name: string) => `${normalizeSkillScope(scope)}|${name}`

export type Provenance = {
  record: (
    scope: string,
    packId: string,
    skills: { name: string; commitSha: string }[],
  ) => Promise<void>
  forget: (scope: string, names: string[]) => Promise<void>
  attach: (origins: SkillOrigin[]) => Promise<PackOrigin[]>
}

export const provenance: Provenance = {
  record: async (scope, packId, skills) => {
    if (skills.length === 0) return
    await packInstalls().bulkWrite(
      skills.map(({ name, commitSha }) => ({
        replaceOne: {
          filter: { _id: installId(scope, name) },
          replacement: {
            scope: normalizeSkillScope(scope),
            name,
            packId,
            commitSha,
            recordedAt: new Date(),
          },
          upsert: true,
        },
      })),
    )
  },
  forget: async (scope, names) => {
    if (names.length === 0) return
    await packInstalls().deleteMany({ _id: { $in: names.map((name) => installId(scope, name)) } })
  },
  attach: async (origins) => {
    if (origins.length === 0) return []
    const ids = origins.map((o) => installId(o.scope, o.name))
    const found = new Map(
      (
        await packInstalls()
          .find({ _id: { $in: ids } })
          .toArray()
      ).map((r) => [r._id, r]),
    )

    return withPackIds(origins, found)
  },
}

/** Marks an origin as the pack's only while it still sits on the commit the pack recorded. */
export function withPackIds(
  origins: SkillOrigin[],
  installs: Map<string, Pick<PackInstall, 'packId' | 'commitSha'>>,
): PackOrigin[] {
  return origins.map((origin) => {
    const install = installs.get(installId(origin.scope, origin.name))

    return install && install.commitSha === origin.commitSha
      ? { ...origin, packId: install.packId }
      : origin
  })
}

/**
 * The plain GitHub install and update on the Skills page leave a pack's skills
 * alone, so one never moves to a commit the pack did not offer and review.
 */
export async function refusePackSkills(
  scope: string,
  names: string[],
  origins: (scope: string) => Promise<PackOrigin[]>,
  enabled: () => boolean = skillPacksEnabled,
): Promise<void> {
  if (!enabled() || names.length === 0) return
  const managed = (await origins(scope)).find((o) => o.packId && names.includes(o.name))

  if (managed)
    throw new AppError(
      409,
      'skill_pack_managed',
      `${managed.name} came from a skill pack; update or remove it from Skill packs`,
    )
}
