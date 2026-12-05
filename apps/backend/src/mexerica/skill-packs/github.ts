// The GitHub API calls skill packs make: one per pack per check round, and one
// per version installed or updated, each cached or sent with the last ETag.
import { AppError } from '@/lib/errors'
import { pinnedFetch } from '@/lib/net/safe-outbound'

import { packRepo } from './sources'

import type { SkillPackSource } from './sources'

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

const confirmedCommits = new Set<string>()

/**
 * GitHub serves a commit pushed to any fork under the official repository's name,
 * so a commit the app sends is installed only when it is on the default branch.
 */
export async function onDefaultBranch(pack: SkillPackSource, sha: string): Promise<boolean> {
  const key = `${packRepo(pack)}@${sha}`

  if (confirmedCommits.has(key)) return true
  const url = `https://api.github.com/repos/${encodeURIComponent(pack.owner)}/${encodeURIComponent(pack.repo)}/compare/${sha}...HEAD?per_page=1`
  const response = await pinnedFetch(url, {
    headers: { accept: 'application/vnd.github+json', 'user-agent': 'mexerica-skill-packs' },
    signal: AbortSignal.timeout(20_000),
  })

  if (response.status === 404) return false
  if (!response.ok)
    throw new AppError(
      503,
      'source_unavailable',
      'GitHub could not confirm this version, try again',
    )
  const { status } = (await response.json()) as { status?: unknown }
  const onBranch = status === 'ahead' || status === 'identical'

  if (onBranch) confirmedCommits.add(key)

  return onBranch
}
