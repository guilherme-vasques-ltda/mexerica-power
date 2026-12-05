// Which skills a skill pack installed. Only the pack routes write it: the names
// are reserved before the install or update writes anything, and settled after
// it from what was actually stored, so a batch that fails half way leaves every
// skill either marked at the install it has or unmarked. A mark names one
// install (commit and install time); deleting the skill and adding it again on
// the Skills page is another install and is not the pack's. The plain GitHub
// routes on the Skills page refuse a pack's skill, and one being written.
import { normalizeSkillScope } from '@/lib/agent/skill-store/scope'
import { db } from '@/lib/db'
import { AppError } from '@/lib/errors'

import { skillPacksEnabled } from './flag'

import type { SkillOrigin } from '@/lib/agent/skill-store/github/origin'

/** How long a reservation holds if the server stops before settling it. */
export const RESERVATION_MS = 15 * 60 * 1000

export type PackInstall = {
  _id: string
  scope: string
  name: string
  packId: string
  /** The install the pack made; null while its first install is being written. */
  commitSha: string | null
  installedAt: Date | null
  /** Set while a pack install or update of this skill is being written. */
  pendingUntil: Date | null
  recordedAt: Date
}

/** An origin, with the pack that installed it when that install is still what is stored. */
export type PackOrigin = SkillOrigin & { packId?: string }

export type LandedSkill = { name: string; commitSha: string; installedAt: Date }

const packInstalls = () => db().collection<PackInstall>('mexerica_skill_pack_installs')

export const installId = (scope: string, name: string) => `${normalizeSkillScope(scope)}|${name}`

export type Provenance = {
  reserve: (scope: string, packId: string, names: string[]) => Promise<void>
  settle: (scope: string, packId: string, names: string[], landed: LandedSkill[]) => Promise<void>
  forget: (scope: string, names: string[]) => Promise<void>
  attach: (origins: SkillOrigin[]) => Promise<PackOrigin[]>
  /** Names of `scope` a pack install or update is writing now. */
  reserved: (scope: string, names: string[]) => Promise<string[]>
}

/**
 * After a write: a skill stored at its target is the pack's at that install; any
 * other keeps the install it had, and one the pack never had a mark for is dropped.
 */
export function settlement(names: string[], landed: LandedSkill[], existing: PackInstall[]) {
  const done = new Set(landed.map((skill) => skill.name))
  const had = new Map(existing.map((install) => [install.name, install]))
  const failed = names.filter((name) => !done.has(name))

  return {
    mark: landed,
    release: failed.filter((name) => had.get(name)?.commitSha),
    drop: failed.filter((name) => !had.get(name)?.commitSha),
  }
}

/** Marks an origin as the pack's only while it is still the install the pack recorded. */
export function withPackIds(
  origins: SkillOrigin[],
  installs: Map<string, Pick<PackInstall, 'packId' | 'commitSha' | 'installedAt'>>,
): PackOrigin[] {
  return origins.map((origin) => {
    const install = installs.get(installId(origin.scope, origin.name))

    return install &&
      install.commitSha === origin.commitSha &&
      install.installedAt?.getTime() === origin.installedAt.getTime()
      ? { ...origin, packId: install.packId }
      : origin
  })
}

export const provenance: Provenance = {
  reserve: async (scope, packId, names) => {
    if (names.length === 0) return
    const now = new Date()

    await packInstalls().bulkWrite(
      names.map((name) => ({
        updateOne: {
          filter: { _id: installId(scope, name) },
          update: {
            $set: {
              packId,
              pendingUntil: new Date(now.getTime() + RESERVATION_MS),
              recordedAt: now,
            },
            $setOnInsert: {
              scope: normalizeSkillScope(scope),
              name,
              commitSha: null,
              installedAt: null,
            },
          },
          upsert: true,
        },
      })),
    )
  },
  settle: async (scope, packId, names, landed) => {
    if (names.length === 0) return
    const existing = await packInstalls()
      .find({ _id: { $in: names.map((name) => installId(scope, name)) } })
      .toArray()
    const { mark, release, drop } = settlement(names, landed, existing)
    const now = new Date()
    const id = (name: string) => installId(scope, name)

    await packInstalls().bulkWrite([
      ...mark.map(({ name, commitSha, installedAt }) => ({
        replaceOne: {
          filter: { _id: id(name) },
          replacement: {
            scope: normalizeSkillScope(scope),
            name,
            packId,
            commitSha,
            installedAt,
            pendingUntil: null,
            recordedAt: now,
          },
          upsert: true,
        },
      })),
      ...release.map((name) => ({
        updateOne: { filter: { _id: id(name) }, update: { $set: { pendingUntil: null } } },
      })),
      ...drop.map((name) => ({ deleteOne: { filter: { _id: id(name) } } })),
    ])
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
  reserved: async (scope, names) => {
    if (names.length === 0) return []
    const live = await packInstalls()
      .find({
        _id: { $in: names.map((name) => installId(scope, name)) },
        pendingUntil: { $gt: new Date() },
      })
      .toArray()

    return live.map((install) => install.name)
  },
}

/**
 * The plain GitHub install and update on the Skills page leave a pack's skills
 * alone, and one a pack is writing, so none moves to a commit the pack did not
 * offer and review.
 */
export async function refusePackSkills(
  scope: string,
  names: string[],
  sources: {
    origins: (scope: string) => Promise<PackOrigin[]>
    reserved: (scope: string, names: string[]) => Promise<string[]>
  },
  enabled: () => boolean = skillPacksEnabled,
): Promise<void> {
  if (!enabled() || names.length === 0) return
  const managed =
    (await sources.origins(scope)).find((o) => o.packId && names.includes(o.name))?.name ??
    (await sources.reserved(scope, names))[0]

  if (managed)
    throw new AppError(
      409,
      'skill_pack_managed',
      `${managed} came from a skill pack; update or remove it from Skill packs`,
    )
}
