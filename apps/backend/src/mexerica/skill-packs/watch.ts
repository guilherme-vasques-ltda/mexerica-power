// Watches each skill pack's official source for a new commit. One server checks
// a pack at a time (a lease in MongoDB), every six hours: one request to the
// GitHub API, with the last ETag so an unchanged repository costs nothing, and a
// download of the archive only while someone has skills from an older commit.
// It never updates a skill: it records which skills have an update and tells
// the people who installed them, who update with one click after reviewing it.
import { discoverSkills } from '@/lib/agent/skill-store/github/discover'
import { fetchRepoArchive } from '@/lib/agent/skill-store/github/install'
import { SKILL_ORIGINS_COLLECTION, skillContentHash } from '@/lib/agent/skill-store/github/origin'
import { parseGithubSource } from '@/lib/agent/skill-store/github/source'
import { skillPackageExists } from '@/lib/agent/skill-store/service'
import { db } from '@/lib/db'
import { pinnedFetch } from '@/lib/net/safe-outbound'
import { logError, logEvent } from '@/lib/observability'

import { pushSkillPackUpdate } from './push'
import { packRepo, SKILL_PACK_SOURCES } from './sources'

import type { SkillPackSource } from './sources'
import type { SkillOrigin } from '@/lib/agent/skill-store/github/origin'

export const CHECK_INTERVAL_MS = 6 * 60 * 60 * 1000
const FIRST_CHECK_MS = 2 * 60 * 1000

type PackCheck = {
  _id: string
  etag: string | null
  latestCommit: string | null
  checkedAt: Date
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

export type LatestCommit =
  | { status: 'same' }
  | { status: 'new'; sha: string; etag: string | null }
  | { status: 'unavailable' }

/** The default branch's head, from the GitHub API, sending the last ETag. */
export async function latestCommit(
  pack: SkillPackSource,
  etag: string | null,
): Promise<LatestCommit> {
  const url = `https://api.github.com/repos/${encodeURIComponent(pack.owner)}/${encodeURIComponent(pack.repo)}/commits/HEAD`
  const response = await pinnedFetch(url, {
    headers: {
      accept: 'application/vnd.github.sha',
      'user-agent': 'mexerica-skill-packs',
      ...(etag ? { 'if-none-match': etag } : {}),
    },
    signal: AbortSignal.timeout(20_000),
  })

  if (response.status === 304) return { status: 'same' }
  // Rate limited, or GitHub is down: try again on the next round.
  if (!response.ok) return { status: 'unavailable' }
  const sha = (await response.text()).trim()

  if (!/^[0-9a-f]{40}$/.test(sha)) return { status: 'unavailable' }

  return { status: 'new', sha, etag: response.headers.get('etag') }
}

const teamOf = (scope: string) => /^teams\/([0-9a-f]{24})(?:\/|$)/.exec(scope)?.[1] ?? null
const personalOwner = (scope: string) =>
  /^teams\/[0-9a-f]{24}\/users\/([0-9a-f]{24})$/.exec(scope)?.[1] ?? null

export type WatchDeps = {
  sources: readonly SkillPackSource[]
  now: () => Date
  /** Takes the pack for this round; false when another server checked it recently. */
  lease: (packId: string, now: Date) => Promise<PackCheck | null>
  save: (packId: string, check: Omit<PackCheck, '_id'>) => Promise<void>
  latest: typeof latestCommit
  download: typeof fetchRepoArchive
  /** Origins of skills from this repository that are still stored, across every scope. */
  origins: (repo: string) => Promise<SkillOrigin[]>
  existing: (packId: string) => Promise<ScopeUpdate[]>
  write: (update: ScopeUpdate) => Promise<void>
  drop: (ids: string[]) => Promise<void>
  push: typeof pushSkillPackUpdate
}

async function storedOrigins(repo: string): Promise<SkillOrigin[]> {
  const origins = await db()
    .collection<SkillOrigin>(SKILL_ORIGINS_COLLECTION)
    .find({ repo })
    .toArray()
  const stored = await Promise.all(origins.map((o) => skillPackageExists(o.scope, o.name)))

  return origins.filter((_, i) => stored[i])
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
      await checks().insertOne({ _id: packId, etag: null, latestCommit: null, checkedAt: now })

      return { _id: packId, etag: null, latestCommit: null, checkedAt: now }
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
  write: async (update) => {
    await scopeUpdates().replaceOne({ _id: update._id }, update, { upsert: true })
  },
  drop: async (ids) => {
    if (ids.length) await scopeUpdates().deleteMany({ _id: { $in: ids } })
  },
  push: pushSkillPackUpdate,
}

/** Which stored origins changed upstream at `sha`, by content, not by commit alone. */
async function changedOrigins(
  pack: SkillPackSource,
  sha: string,
  origins: SkillOrigin[],
  deps: WatchDeps,
) {
  const behind = origins.filter((origin) => origin.commitSha !== sha)

  if (behind.length === 0) return []
  const archive = await deps.download(parseGithubSource(packRepo(pack)), sha)
  const bytes = [...archive.files.values()].reduce((sum, data) => sum + data.byteLength, 0)

  if (bytes > pack.maxBytes) return []

  return behind.filter((origin) => {
    const found = discoverSkills(archive.files, origin.path || null).find(
      (skill) => skill.path === origin.path,
    )

    return found !== undefined && skillContentHash(found.files) !== origin.contentHash
  })
}

/** Records one scope's update and tells its people, once per commit. */
async function recordScope(
  round: { pack: SkillPackSource; sha: string; now: Date; deps: WatchDeps },
  scope: string,
  origins: SkillOrigin[],
  prior: ScopeUpdate | undefined,
) {
  const { pack, sha, now, deps } = round
  const teamId = teamOf(scope)

  if (!teamId) return
  const owner = personalOwner(scope)
  const userIds = owner
    ? [owner]
    : [...new Set(origins.flatMap((o) => (o.installedByUserId ? [o.installedByUserId] : [])))]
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
  const changed = await changedOrigins(pack, sha, await deps.origins(packRepo(pack)), deps)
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
