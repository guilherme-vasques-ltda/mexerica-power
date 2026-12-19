// The one GitHub API call the link watch makes per source and round: the newest
// commit of the linked branch (or the default branch), sent with the last ETag.
import { pinnedFetch } from '@/lib/net/safe-outbound'

import { readLimited } from '../skill-packs/github'

export type Latest =
  | { status: 'same' }
  | { status: 'new'; sha: string; etag: string | null }
  | { status: 'unavailable' }

/** The newest commit of `ref` (or the default branch), sending the last ETag. */
export async function latestSourceCommit(
  repo: string,
  ref: string | null,
  etag: string | null,
): Promise<Latest> {
  const [owner = '', name = ''] = repo.split('/')
  const target = ref ? ref.split('/').map(encodeURIComponent).join('/') : 'HEAD'
  const url = `https://api.github.com/repos/${encodeURIComponent(owner)}/${encodeURIComponent(name)}/commits/${target}`
  const response = await pinnedFetch(url, {
    headers: {
      accept: 'application/vnd.github.sha',
      'user-agent': 'mexerica-skill-links',
      ...(etag ? { 'if-none-match': etag } : {}),
    },
    signal: AbortSignal.timeout(20_000),
  }).catch(() => null)

  if (!response) return { status: 'unavailable' }
  if (response.status === 304) return { status: 'same' }
  if (!response.ok) return { status: 'unavailable' }
  const sha = (await readLimited(response, 256)).trim()

  return /^[0-9a-f]{40}$/.test(sha)
    ? { status: 'new', sha, etag: response.headers.get('etag') }
    : { status: 'unavailable' }
}
