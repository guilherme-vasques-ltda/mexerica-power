// Checks every skill linked to a GitHub source for a new version, in the
// background. One server checks each source (repository and branch) at a time,
// every six hours: one request to the GitHub API with the last ETag, and at most
// one download per new commit. It records what changed for the Skills page and
// never changes a skill: a person reviews each new version before updating.
import { fetchRepoArchive } from '@/lib/agent/skill-store/github/install'
import { parseGithubSource } from '@/lib/agent/skill-store/github/source'
import { db } from '@/lib/db'
import { logError } from '@/lib/observability'

import { liveSkillNotice } from '../live-teams'
import { storedLinkedOrigins } from '../skill-packs/stored-origins'

import { compare } from './compare'
import { latestSourceCommit } from './latest'
import { linkId, modeOf, skillLinks, teamOfScope } from './store'

import type { Archive } from './compare'
import type { Latest } from './latest'
import type { SkillLink } from './store'
import type { SkillOrigin } from '@/lib/agent/skill-store/github/origin'

export const LINK_CHECK_INTERVAL_MS = 6 * 60 * 60 * 1000
const FIRST_CHECK_MS = 3 * 60 * 1000

export type LinkCheck = {
  _id: string
  etag: string | null
  latestCommit: string | null
  checkedAt: Date
}

export type LinkWatchDeps = {
  now: () => Date
  origins: () => Promise<SkillOrigin[]>
  links: (ids: string[]) => Promise<SkillLink[]>
  /** Takes the source for this round; null when another server checked it recently. */
  lease: (sourceId: string, now: Date) => Promise<LinkCheck | null>
  saveCheck: (sourceId: string, check: Partial<Omit<LinkCheck, '_id'>>) => Promise<void>
  latest: (repo: string, ref: string | null, etag: string | null) => Promise<Latest>
  download: (repo: string, sha: string) => Promise<Archive>
  record: (
    origin: SkillOrigin,
    found: Pick<SkillLink, 'update' | 'missing'>,
    now: Date,
  ) => Promise<void>
}

const checks = () => db().collection<LinkCheck>('mexerica_skill_link_checks')

export const sourceId = (origin: Pick<SkillOrigin, 'repo' | 'ref'>) =>
  `${origin.repo}#${origin.ref ?? ''}`

export const defaultLinkWatchDeps: LinkWatchDeps = {
  now: () => new Date(),
  origins: storedLinkedOrigins,
  links: (ids) =>
    skillLinks()
      .find({ _id: { $in: ids } })
      .toArray(),
  lease: async (id, now) => {
    const due = new Date(now.getTime() - LINK_CHECK_INTERVAL_MS + 60_000)
    const previous = await checks().findOneAndUpdate(
      { _id: id, checkedAt: { $lt: due } },
      { $set: { checkedAt: now } },
    )

    if (previous) return previous
    try {
      const first = { _id: id, etag: null, latestCommit: null, checkedAt: now }

      await checks().insertOne(first)

      return first
    } catch {
      return null
    }
  },
  saveCheck: async (id, check) => {
    await checks().updateOne({ _id: id }, { $set: check }, { upsert: true })
  },
  latest: latestSourceCommit,
  download: (repo, sha) => fetchRepoArchive(parseGithubSource(repo), sha),
  record: async (origin, found, now) => {
    const teamId = teamOfScope(origin.scope)

    // Nothing is written again for a team, or a person's own skills, that were deleted.
    if (!teamId || !(await liveSkillNotice({ teamId, scope: origin.scope, userIds: [] }))) return
    await skillLinks().updateOne(
      { _id: linkId(origin.scope, origin.name) },
      {
        $set: { ...found, checkedAt: now },
        $setOnInsert: { scope: origin.scope, teamId, name: origin.name },
      },
      { upsert: true },
    )
  },
}

async function checkSource(group: SkillOrigin[], deps: LinkWatchDeps) {
  const first = group[0]

  if (!first) return
  const now = deps.now()
  const id = sourceId(first)
  const previous = await deps.lease(id, now)

  if (!previous) return
  const latest = await deps.latest(first.repo, first.ref, previous.etag)

  if (latest.status === 'unavailable') return
  const sha = latest.status === 'new' ? latest.sha : previous.latestCommit

  if (!sha) return
  await deps.saveCheck(id, {
    etag: latest.status === 'new' ? latest.etag : previous.etag,
    latestCommit: sha,
    checkedAt: now,
  })
  const behind = group.filter((origin) => origin.commitSha !== sha)
  const archive = behind.length > 0 ? await deps.download(first.repo, sha) : null

  for (const origin of group) {
    const found =
      archive && origin.commitSha !== sha
        ? compare(origin, archive)
        : { update: null, missing: false }

    await deps.record(origin, found, now)
  }
}

/** One round over every linked source. */
export async function checkSkillLinks(deps: LinkWatchDeps = defaultLinkWatchDeps): Promise<void> {
  const origins = await deps.origins()
  const links = await deps.links(origins.map((origin) => linkId(origin.scope, origin.name)))
  const modes = new Map(links.map((link) => [link._id, link]))
  const watched = origins.filter(
    (origin) => modeOf(modes.get(linkId(origin.scope, origin.name))) !== 'off',
  )

  for (const group of Map.groupBy(watched, sourceId).values()) {
    try {
      await checkSource(group, deps)
    } catch (error) {
      logError('mexerica.skill_links.check_failed', error)
    }
  }
}

/** Starts the watch when links are on; returns a stop function. */
export function startSkillLinkWatch(enabled: () => boolean): () => void {
  let running = false
  const round = async () => {
    if (running || !enabled()) return
    running = true
    try {
      await checkSkillLinks()
    } catch (error) {
      logError('mexerica.skill_links.round_failed', error)
    } finally {
      running = false
    }
  }
  const first = setTimeout(() => void round(), FIRST_CHECK_MS)
  const timer = setInterval(() => void round(), 60 * 60 * 1000)

  first.unref()
  timer.unref()

  return () => {
    clearTimeout(first)
    clearInterval(timer)
  }
}
