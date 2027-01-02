import { z } from 'zod'

import { getInstallationToken } from '@/lib/byos/github'
import { GITHUB_API, githubFetch } from '@/lib/byos/github-http'
import { isGithubRateLimitResponse } from '@/mexerica/bot-dispatch/github-api'
import { BotDispatchTransientError } from '@/mexerica/bot-dispatch/idempotency'

const MAX_FILES = 100
const MAX_DIFF_BYTES = 150_000
const pullSchema = z.object({
  state: z.string(),
  changed_files: z.number().int().nonnegative(),
  head: z.object({ sha: z.string().regex(/^[0-9a-f]{40}$/i) }),
})
const filesSchema = z.array(z.object({ filename: z.string().min(1), patch: z.string().optional() }))

export type PullDiff = {
  headSha: string
  files: { filename: string; patch: string }[]
  unread: string[]
}

type PullRead = { kind: 'diff'; diff: PullDiff } | { kind: 'too_large' | 'not_pull' | 'context' }

async function readJson(url: string, token: string, signal: AbortSignal): Promise<unknown> {
  const response = await githubFetch(url, {
    headers: { Authorization: `Bearer ${token}`, Accept: 'application/vnd.github+json' },
    signal,
    redirect: 'error',
  }).catch(() => {
    throw new BotDispatchTransientError('GitHub pull request lookup failed')
  })

  if (response.status >= 500 || (await isGithubRateLimitResponse(response)))
    throw new BotDispatchTransientError(`GitHub pull request lookup returned ${response.status}`)

  return response.ok ? response.json().catch(() => null) : null
}

export async function readPull(
  installationId: number,
  repository: string,
  number: number,
  signal: AbortSignal,
): Promise<PullRead> {
  const { token } = await getInstallationToken(installationId, { pull_requests: 'read' }).catch(
    () => {
      throw new BotDispatchTransientError('GitHub installation token unavailable for review')
    },
  )
  const url = `${GITHUB_API}/repos/${repository}/pulls/${number}`

  for (let attempt = 0; attempt < 2; attempt += 1) {
    const before = pullSchema.safeParse(await readJson(url, token, signal))

    if (!before.success || before.data.state !== 'open') return { kind: 'not_pull' }
    if (before.data.changed_files > MAX_FILES) return { kind: 'too_large' }
    const files = filesSchema.safeParse(
      await readJson(`${url}/files?per_page=${MAX_FILES}`, token, signal),
    )
    const after = pullSchema.safeParse(await readJson(url, token, signal))

    if (!after.success || after.data.state !== 'open') return { kind: 'not_pull' }
    if (after.data.head.sha !== before.data.head.sha) continue
    if (!files.success || files.data.length !== after.data.changed_files) return { kind: 'context' }

    const diff: PullDiff = { headSha: before.data.head.sha, files: [], unread: [] }
    let bytes = 0

    for (const { filename, patch } of files.data) {
      bytes += Buffer.byteLength(filename) + Buffer.byteLength(patch ?? '')
      if (bytes > MAX_DIFF_BYTES) return { kind: 'too_large' }
      if (patch) diff.files.push({ filename, patch })
      else diff.unread.push(filename)
    }

    return { kind: 'diff', diff }
  }

  return { kind: 'context' }
}
