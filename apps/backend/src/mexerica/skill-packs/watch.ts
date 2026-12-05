// Watches each skill pack's official source for a new commit. One server checks
// a pack at a time (a lease in MongoDB), every six hours: one request to the
// GitHub API, with the last ETag so an unchanged repository costs nothing, and at
// most one download of the archive per commit, only while someone is behind it.
// It never updates a skill: it records which skills have an update and tells
// the people who installed them, who update with one click after reviewing it.
import { discoverSkills } from '@/lib/agent/skill-store/github/discover'
import { fetchRepoArchive } from '@/lib/agent/skill-store/github/install'
import { skillContentHash } from '@/lib/agent/skill-store/github/origin'
import { parseGithubSource } from '@/lib/agent/skill-store/github/source'
import { db } from '@/lib/db'
import { getTeamMembership } from '@/lib/identity/teams'
import { logError, logEvent } from '@/lib/observability'

import { skillScopeIsLive } from '../live-teams'

import { latestCommit } from './github'
import { pushSkillPackUpdate } from './push'
import { fromPack, packRepo, SKILL_PACK_SOURCES } from './sources'
import { storedOrigins } from './stored-origins'

import type { PackOrigin } from './provenance'
import type { SkillPackSource } from './sources'

export const CHECK_INTERVAL_MS = 6 * 60 * 60 * 1000
const FIRST_CHECK_MS = 2 * 60 * 1000

export type PackCheck = {
  _id: string
  etag: string | null
  latestCommit: string | null
  checkedAt: Date
  /** Content hash of each skill folder at `commit`, so a later round compares without downloading. */
  hashes?: { commit: string; byPath: Record<string, string> } | null
}

/** Skills of one pack in one scope that have an update, and who hears about it. */
export type ScopeUpdate = {
  _id: string
  scope: string
  teamId: string
  packId: string
  latestCommit: string
  names: string[]
  userIds: string[]
  /** People who already saw the notice for `latestCommit` in the Desktop. */
  seenBy: string[]
  /** The commit a push was sent for, so each commit is announced once. */
  pushedFor: string | null
  checkedAt: Date
}

const checks = () => db().collection<PackCheck>('mexerica_skill_pack_checks')

export const scopeUpdates = () => db().collection<ScopeUpdate>('mexerica_skill_pack_updates')

export const scopeUpdateId = (scope: string, packId: string) => `${scope}|${packId}`

const teamOf = (scope: string) => /^teams\/([0-9a-f]{24})(?:\/|$)/.exec(scope)?.[1] ?? null
const personalOwner = (scope: string) =>
  /^teams\/[0-9a-f]{24}\/users\/([0-9a-f]{24})$/.exec(scope)?.[1] ?? null

export type WatchDeps = {
  sources: readonly SkillPackSource[]
  now: () => Date
  /** Takes the pack for this round; false when another server checked it recently. */
  lease: (packId: string, now: Date) => Promise<PackCheck | null>
  save: (packId: string, check: Partial<Omit<PackCheck, '_id'>>) => Promise<void>
  latest: typeof latestCommit
  download: typeof fetchRepoArchive
  /** Origins of skills from this repository that are still stored, across every scope. */
  origins: (repo: string) => Promise<PackOrigin[]>
  existing: (packId: string) => Promise<ScopeUpdate[]>
  write: (update: ScopeUpdate) => Promise<void>
  drop: (ids: string[]) => Promise<void>
  push: typeof pushSkillPackUpdate
  /** Whether the person is still in the team; nobody else hears about its skills. */
  member: (userId: string, teamId: string) => Promise<boolean>
}

export const defaultWatchDeps: WatchDeps = {
  sources: SKILL_PACK_SOURCES,
  now: () => new Date(),
  lease: async (packId, now) => {
    const due = new Date(now.getTime() - CHECK_INTERVAL_MS + 60_000)
    const previous = await checks().findOneAndUpdate(
      { _id: packId, checkedAt: { $lt: due } },
      { $set: { checkedAt: now } },
    )

    if (previous) return previous
    try {
      const first = { _id: packId, etag: null, latestCommit: null, checkedAt: now, hashes: null }

      await checks().insertOne(first)

      return first
    } catch {
      return null
    }
  },
  save: async (packId, check) => {
    await checks().updateOne({ _id: packId }, { $set: check }, { upsert: true })
  },
  latest: latestCommit,
  download: fetchRepoArchive,
  origins: storedOrigins,
  existing: (packId) => scopeUpdates().find({ packId }).toArray(),
  // One atomic write: `seenBy` is kept for the same commit, so a notice marked seen
  // while the round ran is not shown again, and emptied for a newer one.
  write: async ({ seenBy: _seenBy, ...update }) => {
    // A deleted team, or a person gone from it, gets no notice, even from a round begun before.
    if (!(await skillScopeIsLive(update.teamId, update.scope))) return
    await scopeUpdates().updateOne(
      { _id: update._id },
      [
        {
          $set: {
            ...update,
            seenBy: {
              $cond: [
                { $eq: ['$latestCommit', update.latestCommit] },
                { $ifNull: ['$seenBy', []] },
                [],
              ],
            },
          },
        },
      ],
      { upsert: true },
    )
  },
  drop: async (ids) => {
    if (ids.length) await scopeUpdates().deleteMany({ _id: { $in: ids } })
  },
  push: pushSkillPackUpdate,
  member: async (userId, teamId) => (await getTeamMembership(userId, teamId)) !== null,
}

/** Content hash of each skill folder at `sha`; the archive is downloaded once per commit. */
async function packHashes(
  pack: SkillPackSource,
  sha: string,
  paths: string[],
  cached: PackCheck['hashes'],
  deps: WatchDeps,
) {
  const known = cached?.commit === sha ? cached.byPath : {}

  if (paths.every((path) => path in known)) return known
  const archive = await deps.download(parseGithubSource(packRepo(pack)), sha)
  const bytes = [...archive.files.values()].reduce((sum, data) => sum + data.byteLength, 0)

  if (bytes > pack.maxBytes) return null
  const byPath: Record<string, string> = { ...known }

  for (const path of paths) {
    const found = discoverSkills(archive.files, path || null).find((skill) => skill.path === path)

    // An empty hash records a folder that is no longer a skill, so it is not fetched again.
    byPath[path] = found ? skillContentHash(found.files) : ''
  }
  await deps.save(pack.id, { hashes: { commit: sha, byPath } })

  return byPath
}

/** Which stored origins changed upstream at `sha`, by content, not by commit alone. */
async function changedOrigins(
  pack: SkillPackSource,
  sha: string,
  origins: PackOrigin[],
  cached: PackCheck['hashes'],
  deps: WatchDeps,
) {
  const behind = origins.filter((origin) => origin.commitSha !== sha)

  if (behind.length === 0) return []
  const paths = [...new Set(behind.map((origin) => origin.path))]
  const byPath = await packHashes(pack, sha, paths, cached, deps)

  // Past the size limit the archive tells nothing: the last answer stands.
  if (!byPath) return null

  return behind.filter((origin) => {
    const hash = byPath[origin.path]

    return Boolean(hash) && hash !== origin.contentHash
  })
}

/** Records one scope's update and tells its people, once per commit. */
async function recordScope(
  round: { pack: SkillPackSource; sha: string; now: Date; deps: WatchDeps },
  scope: string,
  origins: PackOrigin[],
  prior: ScopeUpdate | undefined,
) {
  const { pack, sha, now, deps } = round
  const teamId = teamOf(scope)

  if (!teamId) return
  const owner = personalOwner(scope)
  const people = owner
    ? [owner]
    : [...new Set(origins.flatMap((o) => (o.installedByUserId ? [o.installedByUserId] : [])))]
  const still = await Promise.all(people.map((userId) => deps.member(userId, teamId)))
  const userIds = people.filter((_, i) => still[i])
  const update: ScopeUpdate = {
    _id: scopeUpdateId(scope, pack.id),
    scope,
    teamId,
    packId: pack.id,
    latestCommit: sha,
    names: origins.map((o) => o.name).sort((a, b) => a.localeCompare(b)),
    userIds,
    // A newer commit is news again, even to people who saw the last one.
    seenBy: prior?.latestCommit === sha ? prior.seenBy : [],
    pushedFor: prior?.pushedFor ?? null,
    checkedAt: now,
  }

  if (update.pushedFor !== sha) {
    for (const userId of userIds)
      await deps.push(userId, { teamId, title: pack.title, count: update.names.length })
    update.pushedFor = sha
  }
  await deps.write(update)
}

/** One round for one pack; returns the number of scopes with an update. */
export async function checkPack(pack: SkillPackSource, deps: WatchDeps = defaultWatchDeps) {
  const now = deps.now()
  const previous = await deps.lease(pack.id, now)

  if (!previous) return null
  const latest = await deps.latest(pack, previous.etag)

  if (latest.status === 'unavailable') return null
  const sha = latest.status === 'new' ? latest.sha : previous.latestCommit

  if (!sha) return null
  await deps.save(pack.id, {
    etag: latest.status === 'new' ? latest.etag : previous.etag,
    latestCommit: sha,
    checkedAt: now,
  })
  const origins = (await deps.origins(packRepo(pack))).filter((origin) => fromPack(origin, pack))
  const changed = await changedOrigins(pack, sha, origins, previous.hashes ?? null, deps)

  if (!changed) return null
  const byScope = Map.groupBy(changed, (origin) => origin.scope)
  const before = new Map((await deps.existing(pack.id)).map((u) => [u._id, u]))

  for (const [scope, origins] of byScope) {
    const id = scopeUpdateId(scope, pack.id)

    await recordScope({ pack, sha, now, deps }, scope, origins, before.get(id))
    before.delete(id)
  }
  await deps.drop([...before.keys()])
  logEvent('info', 'mexerica.skill_packs.checked', { pack: pack.id, scopes: byScope.size })

  return byScope.size
}

export async function checkSkillPacks(deps: WatchDeps = defaultWatchDeps): Promise<void> {
  for (const pack of deps.sources) {
    try {
      await checkPack(pack, deps)
    } catch (error) {
      logError('mexerica.skill_packs.check_failed', error)
    }
  }
}

/** Starts the watch when skill packs are on; returns a stop function for shutdown. */
export function startSkillPackWatch(enabled: () => boolean): () => void {
  let running = false
  const round = async () => {
    if (running || !enabled()) return
    running = true
    try {
      await checkSkillPacks()
    } finally {
      running = false
    }
  }
  // Every server ticks hourly; the lease lets one of them check each pack every six hours.
  const first = setTimeout(() => void round(), FIRST_CHECK_MS)
  const timer = setInterval(() => void round(), 60 * 60 * 1000)

  first.unref()
  timer.unref()

  return () => {
    clearTimeout(first)
    clearInterval(timer)
  }
}
