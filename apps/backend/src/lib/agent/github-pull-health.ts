// Modified by Guilherme Vasques Ltda for Mexerica. See NOTICE.
import { getInstallationToken } from '@/lib/byos/github'
import { GITHUB_API, githubFetch } from '@/lib/byos/github-http'
import { logEvent } from '@/lib/observability'
import { isGithubRateLimitResponse } from '@/mexerica/bot-dispatch/github-api'

/**
 * Why an open PR is stuck, for its tag's color: checks that failed (red), or a
 * reviewer's requested changes or a merge conflict (yellow). Absent when
 * nothing blocks it.
 */
export type PullHealth = 'checks_failed' | 'changes_requested' | 'conflict'

const FAILED_CONCLUSIONS = new Set([
  'failure',
  'timed_out',
  'cancelled',
  'action_required',
  'startup_failure',
])

export type PullHealthInput = {
  /** Conclusions of the head commit's latest check runs (null while running). */
  checkConclusions: (string | null)[]
  /** The head commit's combined status: success, failure, error or pending. */
  statusState?: string
  /** GitHub's `mergeable_state`; `dirty` means conflicts. */
  mergeableState?: string | null
  /** Reviews in the order GitHub returns them (oldest first). */
  reviews: { user: string; state: string }[]
}

export function pullHealth(input: PullHealthInput): PullHealth | null {
  if (
    input.checkConclusions.some((conclusion) => conclusion && FAILED_CONCLUSIONS.has(conclusion)) ||
    input.statusState === 'failure' ||
    input.statusState === 'error'
  )
    return 'checks_failed'
  // A reviewer's latest decision counts; comments alone change nothing.
  const decisions = new Map<string, string>()

  for (const review of input.reviews) {
    if (['APPROVED', 'CHANGES_REQUESTED', 'DISMISSED'].includes(review.state))
      decisions.set(review.user, review.state)
  }
  if ([...decisions.values()].includes('CHANGES_REQUESTED')) return 'changes_requested'
  if (input.mergeableState === 'dirty') return 'conflict'

  return null
}

/** `orThrow`: an outage or a spent quota throws, so it is never read as an answer about the PR. */
type Ask = { signal?: AbortSignal; orThrow?: boolean }

async function getJson<T>(token: string, path: string, ask: Ask = {}): Promise<T | null> {
  const response = await githubFetch(`${GITHUB_API}${path}`, {
    headers: { Authorization: `Bearer ${token}`, Accept: 'application/vnd.github+json' },
    ...(ask.signal ? { signal: ask.signal } : {}),
  })

  if (!response.ok) {
    logEvent('warn', 'github.resource.health_lookup_failed', { status: response.status })
    if (ask.orThrow && (response.status >= 500 || (await isGithubRateLimitResponse(response))))
      throw new Error(`GitHub gave no answer: ${String(response.status)}`)

    return null
  }

  return (await response.json()) as T
}

const REVIEW_PAGES = 20

/** Every page of a 100-per-page list, in order; null when a page is unreadable. */
async function getPages<T>(token: string, path: string, ask: Ask = {}): Promise<T[] | null> {
  const items: T[] = []

  for (let page = 1; page <= REVIEW_PAGES; page++) {
    const batch = await getJson<T[]>(token, `${path}?per_page=100&page=${String(page)}`, ask)

    if (!batch) return null
    items.push(...batch)
    if (batch.length < 100) break
  }

  return items
}

type PullSummary = { state: string; mergeable_state?: string | null; head: { sha: string } }

export async function verifiedMergedPull(
  installationId: number,
  repository: string,
  number: number,
  resourceId: string,
  mergedAt: Date,
  signal?: AbortSignal,
): Promise<boolean> {
  const ask = { signal, orThrow: true }
  const { token } = await getInstallationToken(installationId)
  const path = `/repos/${repository}/pulls/${String(number)}`
  const pull = await getJson<
    PullSummary & {
      merged?: boolean
      merged_at?: string
      draft?: boolean
      base?: { repo?: { id?: number } }
      requested_reviewers?: unknown[]
      requested_teams?: unknown[]
    }
  >(token, path, ask)

  if (
    pull?.state !== 'closed' ||
    !pull.merged ||
    pull.draft !== false ||
    Date.parse(pull.merged_at ?? '') !== +mergedAt ||
    `${String(pull.base?.repo?.id)}/${String(number)}` !== resourceId ||
    pull.requested_reviewers?.length !== 0 ||
    pull.requested_teams?.length !== 0 ||
    !/^[0-9a-f]{40}$/.test(pull.head?.sha ?? '')
  )
    return false
  const commit = `/repos/${repository}/commits/${pull.head.sha}`
  const [checks, status, reviews] = await Promise.all([
    getJson<{ check_runs: CheckRun[]; total_count: number }>(
      token,
      `${commit}/check-runs?filter=latest&per_page=100`,
      ask,
    ),
    getJson<{ state: string; total_count: number }>(token, `${commit}/status`, ask),
    getPages<{ user: { login: string } | null; state: string }>(token, `${path}/reviews`, ask),
  ])

  return Boolean(
    checks &&
    Array.isArray(checks.check_runs) &&
    checks.total_count === checks.check_runs.length &&
    checks.check_runs.every(
      (run) =>
        run.status === 'completed' &&
        ['success', 'neutral', 'skipped'].includes(run.conclusion ?? ''),
    ) &&
    status &&
    (status.total_count === 0 || status.state === 'success') &&
    reviews &&
    reviews.length < REVIEW_PAGES * 100 &&
    !pullHealth({
      checkConclusions: [],
      reviews: reviews.map((review) => ({ user: review.user?.login ?? '', state: review.state })),
    }),
  )
}

/**
 * The head commit's CI once nothing in it is queued, running or pending, else
 * null. `id` names this exact set of results, so a re-run settles anew.
 */
export type SettledCi = { id: string; summary: string }

type CheckRun = { id: number; name: string; status: string; conclusion: string | null }
type CommitStatus = { id: number; context: string; state: string }

/**
 * Drops a cancelled run that a newer one of the same name replaced on the same
 * commit, as `cancel-in-progress` does. Every other run counts: two workflows
 * can name a job alike, and one passing says nothing about the other.
 */
export function countedRuns<T extends { id: number; name: string; conclusion: string | null }>(
  runs: T[],
): T[] {
  return runs.filter(
    (run) =>
      run.conclusion !== 'cancelled' ||
      !runs.some((other) => other.name === run.name && other.id > run.id),
  )
}

export function settledCi(
  sha: string,
  allRuns: CheckRun[],
  statuses: CommitStatus[],
): SettledCi | null {
  const runs = countedRuns(allRuns)

  if (!runs.length && !statuses.length) return null
  if (runs.some((run) => run.status !== 'completed')) return null
  if (statuses.some((status) => status.state === 'pending')) return null
  const failed = [
    ...runs.filter((run) => FAILED_CONCLUSIONS.has(run.conclusion ?? '')).map((run) => run.name),
    ...statuses
      .filter((status) => ['failure', 'error'].includes(status.state))
      .map((status) => status.context),
  ]

  return {
    id: [...runs.map((run) => `r${String(run.id)}`), ...statuses.map((s) => `s${String(s.id)}`)]
      .sort((a, b) => a.localeCompare(b))
      .join(','),
    summary: `GitHub CI finished on ${sha.slice(0, 7)}: ${
      failed.length ? `failed (${failed.join(', ')})` : 'passed'
    }.`,
  }
}

const CHECK_PAGES = 10

/** Every entry of a counted list, given its first page; null when some are still missing. */
async function wholeList<T>(
  first: T[],
  total: number,
  read: (page: number) => Promise<T[] | undefined>,
): Promise<T[] | null> {
  if (first.length >= total) return first
  const items: T[] = []

  for (let page = 1; items.length < total && page <= CHECK_PAGES; page++) {
    const batch = await read(page)

    if (!batch?.length) break
    items.push(...batch)
  }

  return items.length < total ? null : items
}

/**
 * Asks GitHub what blocks an open PR and whether its head's CI has settled.
 * Null when it is closed or unreadable. Pass `known` when the PR was just
 * fetched, to skip that lookup.
 */
export async function readPull(
  installationId: number,
  repository: string,
  number: number,
  known?: PullSummary,
): Promise<{ health: PullHealth | null; ci: SettledCi | null } | null> {
  const { token } = await getInstallationToken(installationId)
  const pull =
    known ?? (await getJson<PullSummary>(token, `/repos/${repository}/pulls/${String(number)}`))

  if (pull?.state !== 'open') return null
  const sha = pull.head.sha
  const commit = `/repos/${repository}/commits/${sha}`
  const runsPath = `${commit}/check-runs?filter=latest&per_page=100`
  type Runs = { total_count?: number; check_runs: CheckRun[] }
  type Statuses = { state: string; total_count: number; statuses?: CommitStatus[] }
  const [checks, status, reviews] = await Promise.all([
    getJson<Runs>(token, runsPath),
    getJson<Statuses>(token, `${commit}/status`),
    // Oldest first, so a reviewer's later approval can sit past the first page.
    getPages<{ user: { login: string } | null; state: string }>(
      token,
      `/repos/${repository}/pulls/${String(number)}/reviews`,
    ),
  ])

  const runs =
    checks &&
    (await wholeList(
      checks.check_runs,
      checks.total_count ?? checks.check_runs.length,
      async (page) =>
        (await getJson<Runs>(token, `${runsPath}&page=${String(page)}`))?.check_runs,
    ))
  const statuses =
    status?.statuses &&
    (await wholeList(
      status.statuses,
      status.total_count,
      async (page) =>
        (await getJson<Statuses>(token, `${commit}/status?per_page=100&page=${String(page)}`))
          ?.statuses,
    ))

  return {
    health: pullHealth({
      checkConclusions: countedRuns(runs ?? checks?.check_runs ?? []).map((run) => run.conclusion),
      // With no statuses at all GitHub still says "pending"; that blocks nothing.
      statusState: status && status.total_count > 0 ? status.state : undefined,
      mergeableState: pull.mergeable_state,
      reviews: (reviews ?? []).map((review) => ({
        user: review.user?.login ?? '',
        state: review.state,
      })),
    }),
    // Unreadable or partly read CI is never settled.
    ci: runs && statuses ? settledCi(sha, runs, statuses) : null,
  }
}
