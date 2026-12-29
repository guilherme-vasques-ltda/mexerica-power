import { GITHUB_API, githubFetch } from '@/lib/byos/github-http'
import { logEvent } from '@/lib/observability'

export type CheckRun = {
  id: number
  name: string
  status: string
  conclusion: string | null
  head_sha?: string
  details_url?: string | null
  app?: { id?: number; name?: string } | null
}
export type CommitStatus = {
  id: number
  context: string
  state: string
  target_url?: string | null
}

type Page<T> = { items: T[]; total: number; state?: string }
type Read<T> = { items: T[]; total: number | null; complete: boolean; state?: string }

const PAGE_SIZE = 100

export const CHECK_PAGE_LIMIT = 10

async function fetchPage<T>(
  token: string,
  path: string,
  page: number,
  field: 'check_runs' | 'statuses',
  timeoutMs?: number,
): Promise<Page<T> | null> {
  const url = `${GITHUB_API}${path}${path.includes('?') ? '&' : '?'}per_page=${PAGE_SIZE}${
    page === 1 ? '' : `&page=${String(page)}`
  }`

  try {
    const response = await githubFetch(url, {
      headers: { Authorization: `Bearer ${token}`, Accept: 'application/vnd.github+json' },
      ...(timeoutMs === undefined ? {} : { signal: AbortSignal.timeout(timeoutMs) }),
    })

    if (!response.ok) {
      logEvent('warn', 'github.resource.health_lookup_failed', { status: response.status })

      return null
    }
    const body = (await response.json()) as {
      total_count: number
      check_runs?: T[]
      statuses?: T[]
      state?: string
    }
    const items = body[field]

    if (!Number.isSafeInteger(body.total_count) || body.total_count < 0 || !Array.isArray(items))
      return null

    return { items, total: body.total_count, state: body.state }
  } catch {
    return null
  }
}

async function readPages<T extends { id: number }>(
  read: (page: number) => Promise<Page<T> | null>,
  valid: (item: T) => boolean,
) {
  const out: Read<T> = { items: [], total: null, complete: false }
  const ids = new Set<number>()

  for (let page = 1; page <= CHECK_PAGE_LIMIT; page++) {
    const batch = await read(page)

    if (!batch) break
    const consistent = page === 1 || (out.total === batch.total && out.state === batch.state)

    if (!consistent) out.total = null
    else out.total = batch.total
    out.state = batch.state
    const seen = ids.size

    for (const item of batch.items) {
      if (!Number.isSafeInteger(item?.id) || !valid(item) || ids.has(item.id)) continue
      ids.add(item.id)
      out.items.push(item)
    }
    if (!consistent || ids.size - seen !== batch.items.length) break
    if (out.items.length === out.total) {
      out.complete = true
      break
    }
    if (out.items.length > batch.total) {
      out.total = null
      break
    }
    if (batch.items.length < PAGE_SIZE) break
  }

  return out
}

export function prefetchedCheckRuns(token: string, repository: string, ref: string) {
  return fetchPage<CheckRun>(
    token,
    `/repos/${repository}/commits/${ref}/check-runs?filter=latest`,
    1,
    'check_runs',
  )
}

export async function readCommitChecks(
  token: string,
  repository: string,
  sha: string,
  {
    prefetched,
    timeoutMs,
  }: { prefetched?: Promise<Page<CheckRun> | null>; timeoutMs?: number } = {},
) {
  const path = `/repos/${repository}/commits/${encodeURIComponent(sha)}`
  const [checks, statuses] = await Promise.all([
    readPages<CheckRun>(
      async (page) => {
        if (page === 1 && prefetched) {
          const ref = await prefetched

          // A moving ref can seed a complete page only when every run names this commit.
          if (
            ref?.items.length &&
            ref.items.length === ref.total &&
            ref.items.every((run) => run?.head_sha === sha)
          )
            return ref
        }

        // GitHub selects the latest runs. A shared name, even from the same app,
        // can belong to distinct jobs and gives no evidence of supersession.
        return fetchPage<CheckRun>(
          token,
          `${path}/check-runs?filter=latest`,
          page,
          'check_runs',
          timeoutMs,
        )
      },
      (run) =>
        (run.head_sha === undefined || run.head_sha === sha) &&
        typeof run.name === 'string' &&
        typeof run.status === 'string' &&
        (run.conclusion === null || typeof run.conclusion === 'string'),
    ),
    readPages<CommitStatus>(
      (page) => fetchPage<CommitStatus>(token, `${path}/status`, page, 'statuses', timeoutMs),
      (status) =>
        typeof status.context === 'string' &&
        ['pending', 'success', 'failure', 'error'].includes(status.state),
    ),
  ])
  const statusFailure = statuses.items.some((status) => ['failure', 'error'].includes(status.state))
  const statusPending = statuses.items.some((status) => status.state === 'pending')
  const aggregate = statusFailure ? 'failure' : statusPending ? 'pending' : 'success'
  const reported = statuses.state === 'error' ? 'failure' : statuses.state
  const complete =
    checks.complete &&
    statuses.complete &&
    (statuses.total === 0 ||
      (reported === aggregate &&
        new Set(statuses.items.map((status) => status.context)).size === statuses.items.length))
  const loaded = checks.items.length + statuses.items.length
  const total =
    checks.total === null || statuses.total === null ? null : checks.total + statuses.total
  const state = complete ? 'complete' : loaded > 0 || (total ?? 0) > 0 ? 'partial' : 'unavailable'

  return {
    checks: checks.items,
    statuses: statuses.items,
    statusState: statuses.total === 0 ? undefined : statuses.state,
    coverage: { state, loaded, total },
  } as const
}
