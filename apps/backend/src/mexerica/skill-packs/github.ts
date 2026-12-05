// The one GitHub API call skill packs make: the default branch's head, once per
// pack per check round, sent with the last ETag.
import { pinnedFetch } from '@/lib/net/safe-outbound'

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
