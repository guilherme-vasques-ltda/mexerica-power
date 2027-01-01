// The one GitHub API call skill packs make: the default branch's head, once per
// pack per check round, sent with the last ETag.
import { pinnedFetch } from '@/lib/net/safe-outbound'

import type { SkillPackSource } from './sources'

export type LatestCommit =
  | { status: 'same' }
  | { status: 'new'; sha: string; etag: string | null }
  | { status: 'unavailable' }

/** At most `limit` bytes of the body: a commit id is 40. */
export async function readLimited(response: Response, limit: number): Promise<string> {
  const reader = response.body?.getReader()

  if (!reader) return ''
  const chunks: Uint8Array[] = []
  let size = 0

  for (;;) {
    const { done, value } = (await reader.read()) as { done: boolean; value?: Uint8Array }

    if (done || !value) break
    size += value.byteLength
    if (size > limit) {
      await reader.cancel()

      return ''
    }
    chunks.push(value)
  }

  return new TextDecoder().decode(Buffer.concat(chunks))
}

/** The default branch's head, from the GitHub API, sending the last ETag. */
export async function latestCommit(
  pack: SkillPackSource,
  etag: string | null,
): Promise<LatestCommit> {
  // The version is ours to move, so the source is not asked for a newer one.
  if (pack.commit) return { status: 'new', sha: pack.commit, etag: null }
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
  const sha = (await readLimited(response, 256)).trim()

  if (!/^[0-9a-f]{40}$/.test(sha)) return { status: 'unavailable' }

  return { status: 'new', sha, etag: response.headers.get('etag') }
}
