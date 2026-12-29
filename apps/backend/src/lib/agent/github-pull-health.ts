// Modified by Guilherme Vasques Ltda for Mexerica. See NOTICE.
import { getInstallationToken } from '@/lib/byos/github'
import { GITHUB_API, githubFetch } from '@/lib/byos/github-http'
import { logEvent } from '@/lib/observability'
import { isGithubRateLimitResponse } from '@/mexerica/bot-dispatch/github-api'
import { readCommitChecks } from '@/mexerica/github/commit-checks'

import type { CheckRun, CommitStatus } from '@/mexerica/github/commit-checks'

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
  'stale',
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

/**
 * Each check's newest run. GitHub's `filter=latest` keeps one per check suite,
 * so a run that a later workflow run replaced on the same commit, such as one
 * cancelled by `cancel-in-progress`, still comes back beside its replacement.
 */
export function latestRuns<T extends Pick<CheckRun, 'id' | 'name' | 'app'>>(runs: T[]): T[] {
  const newest = new Map<string, T>()

  for (const run of runs) {
    const key = `${run.app?.id ?? ''}:${run.name}`

    if (run.id > (newest.get(key)?.id ?? -1)) newest.set(key, run)
  }

  return [...newest.values()]
}

export function settledCi(
  sha: string,
  allRuns: CheckRun[],
  statuses: CommitStatus[],
): SettledCi | null {
  const runs = latestRuns(allRuns)

  if (!runs.length && !statuses.length) return null
  if (
    runs.some(
      (run) =>
        run.status !== 'completed' ||
        (!FAILED_CONCLUSIONS.has(run.conclusion ?? '') &&
          !['success', 'neutral', 'skipped'].includes(run.conclusion ?? '')),
    )
  )
    return null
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
  expectedSha?: string,
): Promise<{ health: PullHealth | null; ci: SettledCi | null } | null> {
  const { token } = await getInstallationToken(installationId)
  const path = `/repos/${repository}/pulls/${String(number)}`
  const pull = known ?? (await getJson<PullSummary>(token, path))

  if (pull?.state !== 'open' || !pull.head?.sha) return null
  const sha = pull.head.sha

  if (expectedSha && sha !== expectedSha) return null
  const [ci, reviews] = await Promise.all([
    readCommitChecks(token, repository, sha),
    // Oldest first, so a reviewer's later approval can sit past the first page.
    getPages<{ user: { login: string } | null; state: string }>(token, `${path}/reviews`),
  ])
  const current = known ?? (await getJson<PullSummary>(token, path))

  if (current?.state !== 'open' || current.head?.sha !== sha) return null

  return {
    health: pullHealth({
      checkConclusions: latestRuns(ci.checks).map((run) => run.conclusion),
      statusState: ci.statuses.some((status) => ['failure', 'error'].includes(status.state))
        ? 'failure'
        : ci.statusState,
      mergeableState: current.mergeable_state,
      reviews: (reviews ?? []).map((review) => ({
        user: review.user?.login ?? '',
        state: review.state,
      })),
    }),
    ci:
      ci.coverage.state === 'complete' &&
      (ci.statusState === undefined ||
        ci.statusState === 'success' ||
        (['failure', 'error'].includes(ci.statusState) &&
          ci.statuses.some((status) => ['failure', 'error'].includes(status.state))))
        ? settledCi(sha, ci.checks, ci.statuses)
        : null,
  }
}
