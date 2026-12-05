// Which skills a skill pack installed. Pack operations write it, and a local
// edit on the Skills page forgets it, holding the skill's lock (pack-writes.ts):
// before writing, the record takes the
// operation, its mutation id and the commit it writes; after, it is settled from
// what was stored. A write counts only by its own identity: the skill store
// records, under the operation's mutation id, the files it wrote. A record with a
// write not settled yet keeps every other writer off the skill. A skill is the
// pack's while its stored origin is the install the pack recorded and its files
// are still the ones that install stored; deleting it and adding it again on the
// Skills page is another install, and a file edited anywhere makes it local.
import { skillMetadataRepository } from '@/lib/agent/skill-store/metadata'
import { normalizeSkillScope } from '@/lib/agent/skill-store/scope'
import { db } from '@/lib/db'

import type { SkillOrigin } from '@/lib/agent/skill-store/github/origin'

/** An operation writing this skill, and until when its lock was last renewed. */
export type PackWrite = {
  opId: string
  mutationId: string
  commitSha: string
  since: Date
  until: Date
}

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
export type PackOrigin = SkillOrigin & {
  packId?: string
  /** The pack wrote this skill and that write is not settled: its files are the pack's own. */
  pending?: true
}

const packInstalls = () => db().collection<PackInstall>('mexerica_skill_pack_installs')

export const installId = (scope: string, name: string) => `${normalizeSkillScope(scope)}|${name}`

/** The skill store's mutation ids for one skill's files: an install's, then an update's. */
export const writtenKeys = (mutationId: string, name: string) => [
  `${mutationId}:${name}`,
  `${mutationId}:${name}:put`,
]

/**
 * The install of `origin` the pack stands behind, or null: the one its pending
 * write stored (`written`: the store recorded that write's files) at its
 * commit, or else the one it recorded.
 */
export function packInstallOf(mark: Mark, origin: SkillOrigin | undefined, written = false) {
  if (!origin) return null
  const { write } = mark

  if (write && written && origin.commitSha === write.commitSha && origin.installedAt >= write.since)
    return { commitSha: origin.commitSha, installedAt: origin.installedAt }
  if (
    mark.commitSha === origin.commitSha &&
    mark.installedAt?.getTime() === origin.installedAt.getTime()
  )
    return { commitSha: mark.commitSha, installedAt: mark.installedAt }

  return null
}

/** Whether the origin is the one the pending write stored, at its commit. */
const landed = (install: Mark, origin: SkillOrigin | undefined) =>
  Boolean(
    install.write &&
    origin &&
    origin.commitSha === install.write.commitSha &&
    origin.installedAt >= install.write.since,
  )

export function withPackIds(
  origins: SkillOrigin[],
  installs: Map<string, Pick<PackInstall, 'packId'> & Mark>,
  written: ReadonlySet<string> = new Set(),
): PackOrigin[] {
  return origins.map((origin) => {
    const id = installId(origin.scope, origin.name)
    const install = installs.get(id)

    if (!install || !packInstallOf(install, origin, written.has(id))) return origin

    return install.write
      ? { ...origin, packId: install.packId, pending: true as const }
      : { ...origin, packId: install.packId }
  })
}

/** Whether a skill's files are still the ones its install stored: an edit makes it local. */
export function storedAsInstalled(
  installed: Record<string, string>,
  current: Record<string, string>,
) {
  const keys = Object.keys(installed)

  return (
    keys.length === Object.keys(current).length &&
    keys.every((key) => installed[key] === current[key])
  )
}

/**
 * Drops the pack from each origin whose files changed since its install, by
 * `etags`. A skill with a pack write not settled keeps it, so the pack still
 * lists it, as edited, and can remove it; the pack never writes over it.
 */
export async function withoutLocalEdits(
  origins: PackOrigin[],
  etags: (origin: SkillOrigin) => Promise<Record<string, string>>,
): Promise<PackOrigin[]> {
  return Promise.all(
    origins.map(async (origin) => {
      if (
        !origin.packId ||
        origin.pending ||
        storedAsInstalled(origin.installedEtags, await etags(origin))
      )
        return origin
      const { packId: _local, ...local } = origin

      return local
    }),
  )
}

export type Provenance = {
  /** Records that `op` writes each named skill at its commit; call holding the locks. */
  begin: (
    scope: string,
    packId: string,
    op: Omit<PackWrite, 'commitSha'>,
    commits: Record<string, string>,
    origins: SkillOrigin[],
    /** Unsettled writes this one replaces (pack-writes.ts settles or takes them first). */
    takeOver?: string[],
  ) => Promise<void>
  /** Moves the end of `opId`'s lease as its lock is renewed. */
  extend: (scope: string, opId: string, names: string[], until: Date) => Promise<void>
  /**
   * Settles what `opId` wrote, by the store's record of its files: by the writer
   * when its write ends, or by the next writer once that write is surely over.
   * A record another operation took since is left alone.
   */
  finish: (scope: string, opId: string, names: string[], origins: SkillOrigin[]) => Promise<void>
  /** Records of `names` with a write not settled yet. */
  unsettled: (scope: string, names: string[]) => Promise<PackInstall[]>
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

/** Whether the skill store recorded this pending write's files as written. */
async function wrote(install: PackInstall): Promise<boolean> {
  if (!install.write) return false
  const results = await Promise.all(
    writtenKeys(install.write.mutationId, install.name).map((key) =>
      skillMetadataRepository().getResult(key),
    ),
  )

  return results.some((result) => result?.status === 'applied')
}

export const provenance: Provenance = {
  begin: async (scope, packId, op, commits, origins, takeOver = []) => {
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
            // Never over an unsettled write, unless this operation took it over.
            filter: {
              _id: installId(scope, name),
              $or: [{ write: null }, { 'write.opId': { $in: takeOver } }],
            },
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
  extend: async (scope, opId, names, until) => {
    if (names.length === 0) return
    await packInstalls().updateMany(
      { _id: { $in: names.map((name) => installId(scope, name)) }, 'write.opId': opId },
      { $set: { 'write.until': until } },
    )
  },
  finish: async (scope, opId, names, origins) => {
    if (names.length === 0) return
    const stored = byName(origins, scope)
    const mine = (await findInstalls(scope, names)).filter((i) => i.write?.opId === opId)

    for (const install of mine) {
      const written = await wrote(install)
      const settled = packInstallOf(install, stored.get(install.name), written)
      const filter = { _id: install._id, 'write.opId': opId }

      // Files stored but not their origin: unresolved, so the skill stays refused.
      if (written && !landed(install, stored.get(install.name))) continue
      if (settled)
        await packInstalls().updateOne(filter, {
          $set: { ...settled, packId: install.packId, write: null },
        })
      else if (install.commitSha === null) await packInstalls().deleteOne(filter)
      else await packInstalls().updateOne(filter, { $set: { write: null } })
    }
  },
  unsettled: async (scope, names) =>
    names.length === 0
      ? []
      : packInstalls()
          .find({
            _id: { $in: names.map((name) => installId(scope, name)) },
            write: { $ne: null },
          })
          .toArray(),
  forget: async (scope, names) => {
    if (names.length === 0) return
    await packInstalls().deleteMany({ _id: { $in: names.map((name) => installId(scope, name)) } })
  },
  attach: async (origins) => {
    if (origins.length === 0) return []
    const found = await packInstalls()
      .find({ _id: { $in: origins.map((o) => installId(o.scope, o.name)) } })
      .toArray()
    const written = new Set<string>()

    for (const install of found) if (await wrote(install)) written.add(install._id)

    return withPackIds(origins, new Map(found.map((r) => [r._id, r])), written)
  },
}
