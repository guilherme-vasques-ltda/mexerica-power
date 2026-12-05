// Which skills a skill pack installed. Only the pack routes write it, holding
// the skill's lock (locks.ts): before writing, the record takes the operation
// and the commit it writes; after, it is settled from what was stored. A skill
// is the pack's while its stored origin is the install the pack recorded, or
// the one an operation wrote at its target commit even if the server stopped
// before settling. Deleting a skill and adding it again on the Skills page is
// another install, and is not the pack's.
import { normalizeSkillScope } from '@/lib/agent/skill-store/scope'
import { db } from '@/lib/db'
import { AppError } from '@/lib/errors'

import { skillPacksEnabled } from './flag'

import type { Locks } from './locks'
import type { SkillOrigin } from '@/lib/agent/skill-store/github/origin'

/** An operation writing this skill: the commit it moves to, and while it holds the lock. */
export type PackWrite = { opId: string; commitSha: string; since: Date; until: Date }

export type PackInstall = {
  _id: string
  scope: string
  name: string
  packId: string
  /** The install the pack made; null before its first one is settled. */
  commitSha: string | null
  installedAt: Date | null
  write: PackWrite | null
  recordedAt: Date
}

type Mark = Pick<PackInstall, 'commitSha' | 'installedAt' | 'write'>

/** An origin, with the pack that installed it when that install is still what is stored. */
export type PackOrigin = SkillOrigin & { packId?: string }

const packInstalls = () => db().collection<PackInstall>('mexerica_skill_pack_installs')

export const installId = (scope: string, name: string) => `${normalizeSkillScope(scope)}|${name}`

/** The install of `origin` the pack can stand behind, or null. */
export function packInstallOf(mark: Mark, origin: SkillOrigin | undefined) {
  if (!origin) return null
  const { write } = mark

  if (
    write &&
    origin.commitSha === write.commitSha &&
    origin.installedAt >= write.since &&
    origin.installedAt <= write.until
  )
    return { commitSha: origin.commitSha, installedAt: origin.installedAt }
  if (
    mark.commitSha === origin.commitSha &&
    mark.installedAt?.getTime() === origin.installedAt.getTime()
  )
    return { commitSha: mark.commitSha, installedAt: mark.installedAt }

  return null
}

export function withPackIds(
  origins: SkillOrigin[],
  installs: Map<string, Pick<PackInstall, 'packId'> & Mark>,
): PackOrigin[] {
  return origins.map((origin) => {
    const install = installs.get(installId(origin.scope, origin.name))

    return install && packInstallOf(install, origin)
      ? { ...origin, packId: install.packId }
      : origin
  })
}

export type Provenance = {
  /** Records that `op` writes each named skill at its commit; call holding the locks. */
  begin: (
    scope: string,
    packId: string,
    op: Omit<PackWrite, 'commitSha'>,
    commits: Record<string, string>,
    origins: SkillOrigin[],
  ) => Promise<void>
  /** Settles what `opId` wrote; records another operation took are left alone. */
  finish: (scope: string, opId: string, names: string[], origins: SkillOrigin[]) => Promise<void>
  forget: (scope: string, names: string[]) => Promise<void>
  attach: (origins: SkillOrigin[]) => Promise<PackOrigin[]>
}

const byName = (origins: SkillOrigin[], scope: string) =>
  new Map(
    origins
      .filter((o) => normalizeSkillScope(o.scope) === normalizeSkillScope(scope))
      .map((o) => [o.name, o]),
  )

const findInstalls = (scope: string, names: string[]) =>
  packInstalls()
    .find({ _id: { $in: names.map((name) => installId(scope, name)) } })
    .toArray()

export const provenance: Provenance = {
  begin: async (scope, packId, op, commits, origins) => {
    const names = Object.keys(commits)

    if (names.length === 0) return
    const stored = byName(origins, scope)
    const existing = new Map((await findInstalls(scope, names)).map((i) => [i.name, i]))
    const now = new Date()

    await packInstalls().bulkWrite(
      names.map((name) => {
        const had = existing.get(name)
        const kept = had ? packInstallOf(had, stored.get(name)) : null

        return {
          replaceOne: {
            filter: { _id: installId(scope, name) },
            replacement: {
              scope: normalizeSkillScope(scope),
              name,
              packId: kept && had ? had.packId : packId,
              commitSha: kept?.commitSha ?? null,
              installedAt: kept?.installedAt ?? null,
              write: { ...op, commitSha: commits[name] ?? '' },
              recordedAt: now,
            },
            upsert: true,
          },
        }
      }),
    )
  },
  finish: async (scope, opId, names, origins) => {
    if (names.length === 0) return
    const stored = byName(origins, scope)
    const mine = (await findInstalls(scope, names)).filter((i) => i.write?.opId === opId)

    if (mine.length === 0) return
    await packInstalls().bulkWrite(
      mine.map((install) => {
        const settled = packInstallOf(install, stored.get(install.name))
        const filter = { _id: install._id, 'write.opId': opId }

        return settled
          ? {
              updateOne: {
                filter,
                update: { $set: { ...settled, packId: install.packId, write: null } },
              },
            }
          : { deleteOne: { filter } }
      }),
    )
  },
  forget: async (scope, names) => {
    if (names.length === 0) return
    await packInstalls().deleteMany({ _id: { $in: names.map((name) => installId(scope, name)) } })
  },
  attach: async (origins) => {
    if (origins.length === 0) return []
    const found = await packInstalls()
      .find({ _id: { $in: origins.map((o) => installId(o.scope, o.name)) } })
      .toArray()

    return withPackIds(origins, new Map(found.map((r) => [r._id, r])))
  },
}

/**
 * The plain GitHub install and update on the Skills page take the skills' locks,
 * then leave a pack's skills alone, so none moves to a commit the pack did not
 * offer and review, and none is written while a pack writes it.
 */
export async function refusePackSkills(
  scope: string,
  names: string[],
  sources: { origins: (scope: string) => Promise<PackOrigin[]>; locks: Locks; lockMs: number },
  enabled: () => boolean = skillPacksEnabled,
): Promise<void> {
  if (!enabled() || names.length === 0) return
  const owner = `plain:${crypto.randomUUID()}`

  if (!(await sources.locks.acquire(scope, names, owner, sources.lockMs)))
    throw new AppError(409, 'skill_pack_managed', 'A skill pack is changing these skills')
  const managed = (await sources.origins(scope)).find((o) => o.packId && names.includes(o.name))

  if (managed) {
    await sources.locks.release(scope, names, owner)
    throw new AppError(
      409,
      'skill_pack_managed',
      `${managed.name} came from a skill pack; update or remove it from Skill packs`,
    )
  }
}
