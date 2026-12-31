// Git and repository reads for the Wiki: the branch's current commit, its file tree, files,
// and the comparison between two commits. A repository with no commits is simply empty.
import { GITHUB_API, githubFetch, githubHeaders, installationTokenForRepo } from './github'

export type ChangedFile = { filename: string; status?: string; patch?: string }
export type CompareResult = {
  files: ChangedFile[]
  commits: string[]
  truncated: boolean
}
export type CommitLookup = { sha: string | null; etag?: string }

async function get(
  token: string | null,
  path: string,
  etag?: string,
): Promise<{ status: number; data: unknown; etag?: string } | null> {
  try {
    const response = await githubFetch(`${GITHUB_API}${path}`, {
      headers: {
        ...githubHeaders(token ?? undefined),
        ...(etag ? { 'If-None-Match': etag } : {}),
      },
    })
    const nextEtag = response.headers.get('etag') ?? undefined

    if (response.status === 304) return { status: 304, data: null, etag: nextEtag }
    if (!response.ok) return { status: response.status, data: null, etag: nextEtag }

    return { status: response.status, data: await response.json(), etag: nextEtag }
  } catch {
    return null
  }
}

/** The commit the project branch points at now: no `sha` when it is empty, null when unreadable. */
export async function branchCommit(
  teamId: string,
  fullName: string,
  branch: string,
  etag?: string,
): Promise<CommitLookup | null> {
  const token = await installationTokenForRepo(teamId, fullName)
  const found = await get(token, `/repos/${fullName}/commits/${encodeURIComponent(branch)}`, etag)

  if (!found) return null
  if (found.status === 304) return { sha: null }
  if (found.status === 409) return { sha: null }
  if (found.status !== 200) return null
  const sha = (found.data as { sha?: unknown } | null)?.sha

  return {
    sha: typeof sha === 'string' && sha ? sha : null,
    ...(found.etag ? { etag: found.etag } : {}),
  }
}

/** Every file at a commit, up to what GitHub lists for a very large repository. */
export async function repoTree(teamId: string, fullName: string, sha: string): Promise<string[]> {
  const token = await installationTokenForRepo(teamId, fullName)
  const found = await get(
    token,
    `/repos/${fullName}/git/trees/${encodeURIComponent(sha)}?recursive=1`,
  )

  if (found?.status !== 200) throw new Error('GitHub did not list the repository')
  const rows = (found.data as { tree?: unknown } | null)?.tree

  return Array.isArray(rows)
    ? rows.flatMap((row: { path?: unknown; type?: unknown }) =>
        row.type === 'blob' && typeof row.path === 'string' ? [row.path] : [],
      )
    : []
}

/** One file's text at a commit; null when missing, binary or too large to read. */
export async function repoFile(
  teamId: string,
  fullName: string,
  path: string,
  ref: string,
  maxBytes = 120_000,
): Promise<string | null> {
  const token = await installationTokenForRepo(teamId, fullName)
  const encoded = path.split('/').map(encodeURIComponent).join('/')
  const found = await get(
    token,
    `/repos/${fullName}/contents/${encoded}?ref=${encodeURIComponent(ref)}`,
  )

  if (!found || found.status !== 200) return null
  const data = found.data as { type?: unknown; encoding?: unknown; content?: unknown } | null

  if (
    !data ||
    data.type !== 'file' ||
    data.encoding !== 'base64' ||
    typeof data.content !== 'string'
  )
    return null
  try {
    const bytes = Buffer.from(data.content.replaceAll('\n', ''), 'base64')

    if (bytes.length > maxBytes || bytes.includes(0)) return null
    const text = bytes.toString('utf8')

    return text.includes('\uFFFD') ? null : text
  } catch {
    return null
  }
}

/** The changes between two commits; null when the older one no longer exists. */
export async function compareCommits(
  teamId: string,
  fullName: string,
  base: string,
  head: string,
): Promise<CompareResult | null> {
  const token = await installationTokenForRepo(teamId, fullName)
  const found = await get(
    token,
    `/repos/${fullName}/compare/${encodeURIComponent(base)}...${encodeURIComponent(head)}`,
  )

  if (found?.status === 404 || found?.status === 422) return null
  if (found?.status !== 200) throw new Error('GitHub did not compare the commits')
  const data = found.data as {
    files?: unknown
    commits?: unknown
  } | null
  const rawFiles = Array.isArray(data?.files) ? data.files : []
  const files: ChangedFile[] = rawFiles.flatMap((item: unknown) => {
    const row = item as { filename?: unknown; status?: unknown; patch?: unknown }

    return typeof row.filename === 'string'
      ? [
          {
            filename: row.filename,
            ...(typeof row.status === 'string' ? { status: row.status } : {}),
            ...(typeof row.patch === 'string' ? { patch: row.patch } : {}),
          },
        ]
      : []
  })
  const commits = Array.isArray(data?.commits)
    ? data.commits.flatMap((item: unknown) => {
        const message = (item as { commit?: { message?: unknown } } | null)?.commit?.message

        if (typeof message !== 'string') return []
        const title = message.split('\n')[0]?.trim()

        return title ? [title.slice(0, 200)] : []
      })
    : []

  return { files, commits, truncated: files.length >= 300 }
}
