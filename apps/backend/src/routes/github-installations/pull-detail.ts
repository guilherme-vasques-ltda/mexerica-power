import { z } from 'zod'

import { latestRuns, pullBlockers, reviewDecisions } from '@/lib/agent/github-pull-health'
import { GithubApiError, getInstallationToken } from '@/lib/byos/github'
import { AppError } from '@/lib/errors'
import { zv } from '@/lib/validate'
import { prefetchedCheckRuns, readCommitChecks } from '@/mexerica/github/commit-checks'
import { readPullReviews, samePullVersion } from '@/mexerica/github/pull-api'
import { githubJsonFor, handleGithubError } from '@/routes/github-installations/shared'

import type { GithubInstallationVariables } from '@/middleware/auth'
import type { Hono } from 'hono'

const pullParamSchema = z.object({
  owner: z.string().min(1),
  repo: z.string().min(1),
  pullNumber: z.coerce.number().int().positive(),
})

type User = { login: string; avatar_url: string }

type RawPull = {
  number: number
  title: string
  state: 'open' | 'closed'
  draft: boolean
  body: string | null
  merged: boolean
  mergeable: boolean | null
  mergeable_state: string
  user: User | null
  labels: { name: string; color: string }[]
  created_at: string
  updated_at: string
  html_url: string
  head: { ref: string; sha: string }
  base: { ref: string; sha: string }
  additions: number
  deletions: number
  changed_files: number
  commits: number
  comments: number
  review_comments: number
  requested_reviewers: User[]
  assignees: User[]
  milestone: { title: string } | null
}

type RawReview = {
  id: number
  user: User | null
  state: string
  body: string | null
  submitted_at: string | null
  html_url: string
}

type RawComment = {
  id: number
  user: User | null
  body: string
  created_at: string
  updated_at: string
  html_url: string
  path?: string
  line?: number | null
  original_line?: number | null
  diff_hunk?: string
}

type RawCommit = {
  sha: string
  html_url: string
  author: User | null
  commit: {
    message: string
    author: { name: string } | null
    committer: { date: string } | null
  }
}

type RawFile = {
  filename: string
  status: string
  additions: number
  deletions: number
  changes: number
  patch?: string
  previous_filename?: string
}

const hasStatus = (error: unknown, ...statuses: number[]) =>
  error instanceof GithubApiError && statuses.includes(error.status)

// Pull requests that could not be read in the last ten minutes, and until when
// that counts. A link chip asks for one again every minute: reading it alone
// first keeps that at one call. Only the order of the calls depends on this.
const unreadableUntil = new Map<string, number>()

export function registerGithubPullDetailRoute(
  installationScoped: Hono<{ Variables: GithubInstallationVariables }>,
) {
  installationScoped.get(
    '/repositories/:owner/:repo/pulls/:pullNumber',
    zv('param', pullParamSchema),
    async (c) => {
      const installationId = c.get('githubInstallationId')
      const { owner, repo, pullNumber } = c.req.valid('param')
      const base = `https://api.github.com/repos/${encodeURIComponent(owner)}/${encodeURIComponent(repo)}`

      try {
        const { token } = await getInstallationToken(installationId)
        const githubJson = githubJsonFor(token, base)
        const repository = `${encodeURIComponent(owner)}/${encodeURIComponent(repo)}`
        const key = `${String(installationId)}:${owner}/${repo}#${String(pullNumber)}`
        const pullPath = `/pulls/${String(pullNumber)}`
        const pull = githubJson<RawPull>(pullPath).catch((error: unknown) => {
          if (unreadableUntil.size >= 1000) unreadableUntil.clear()
          unreadableUntil.set(key, Date.now() + 10 * 60_000)
          throw error
        })

        if ((unreadableUntil.get(key) ?? 0) > Date.now()) await pull
        const firstPage = prefetchedCheckRuns(
          token,
          repository,
          `refs/pull/${String(pullNumber)}/head`,
        )
        const details = Promise.all([
          readPullReviews<RawReview>(
            token,
            `/repos/${repository}/pulls/${String(pullNumber)}/reviews`,
          ),
          githubJson<RawComment[]>(`/issues/${String(pullNumber)}/comments?per_page=100`),
          githubJson<RawComment[]>(`/pulls/${String(pullNumber)}/comments?per_page=100`),
          githubJson<RawCommit[]>(`/pulls/${String(pullNumber)}/commits?per_page=100`),
          githubJson<RawFile[]>(`/pulls/${String(pullNumber)}/files?per_page=100`),
          pull.then((pr) => readCommitChecks(token, repository, pr.head.sha, firstPage)),
        ])

        // The pull request's own error decides the answer, so the others wait for it.
        void Promise.allSettled([details])
        const pr = await pull

        unreadableUntil.delete(key)
        const [rawReviews, rawComments, rawReviewComments, rawCommits, rawFiles, rawChecks] =
          await details
        const current = await githubJson<RawPull>(pullPath)

        if (!samePullVersion(pr, current))
          throw new AppError(
            409,
            'pull_revision_unconfirmed',
            'The pull request changed while loading. Try again.',
          )
        const conversation = [...rawComments, ...rawReviewComments].sort((a, b) =>
          a.created_at.localeCompare(b.created_at),
        )

        const checks = latestRuns(rawChecks.checks)
        const statusFailed =
          ['failure', 'error'].includes(rawChecks.statusState ?? '') ||
          rawChecks.statuses.some((status) => ['failure', 'error'].includes(status.state))
        const blockers =
          pr.state === 'open'
            ? pullBlockers({
                checkConclusions: checks.map((run) => run.conclusion),
                statusState: statusFailed ? 'failure' : rawChecks.statusState,
                mergeable: current.mergeable,
                mergeableState: current.mergeable_state,
                reviews: reviewDecisions(rawReviews.items, current),
              })
            : []

        return c.json({
          number: pr.number,
          title: pr.title,
          state: pr.state,
          draft: pr.draft,
          body: pr.body,
          merged: pr.merged,
          mergeable: current.mergeable,
          mergeableState: current.mergeable_state,
          author: pr.user?.login ?? 'ghost',
          authorAvatarUrl: pr.user?.avatar_url ?? '',
          labels: pr.labels.map((label) => ({ name: label.name, color: label.color })),
          createdAt: pr.created_at,
          updatedAt: pr.updated_at,
          htmlUrl: pr.html_url,
          headRef: pr.head.ref,
          baseRef: pr.base.ref,
          headSha: pr.head.sha,
          baseSha: pr.base.sha,
          additions: pr.additions,
          deletions: pr.deletions,
          changedFiles: pr.changed_files,
          commits: pr.commits,
          comments: pr.comments,
          reviewComments: pr.review_comments,
          requestedReviewers: current.requested_reviewers.map((user) => ({
            login: user.login,
            avatarUrl: user.avatar_url,
          })),
          assignees: pr.assignees.map((user) => ({
            login: user.login,
            avatarUrl: user.avatar_url,
          })),
          milestone: pr.milestone?.title ?? null,
          reviewsComplete: rawReviews.complete,
          blockers,
          reviews: rawReviews.items.map((review) => ({
            id: review.id,
            author: review.user?.login ?? 'ghost',
            authorAvatarUrl: review.user?.avatar_url ?? '',
            state: review.state,
            body: review.body,
            submittedAt: review.submitted_at,
            htmlUrl: review.html_url,
          })),
          conversation: conversation.map((comment) => ({
            id: comment.id,
            author: comment.user?.login ?? 'ghost',
            authorAvatarUrl: comment.user?.avatar_url ?? '',
            body: comment.body,
            createdAt: comment.created_at,
            updatedAt: comment.updated_at,
            htmlUrl: comment.html_url,
            path: comment.path,
            line: comment.line ?? comment.original_line,
            diffHunk: comment.diff_hunk,
          })),
          commitHistory: rawCommits.map((commit) => ({
            sha: commit.sha,
            headline: commit.commit.message.split('\n')[0],
            author: commit.author?.login ?? commit.commit.author?.name ?? 'ghost',
            authorAvatarUrl: commit.author?.avatar_url ?? '',
            committedAt: commit.commit.committer?.date ?? pr.created_at,
            htmlUrl: commit.html_url,
          })),
          // A run replaced on the same commit, such as one cancelled by
          // `cancel-in-progress`, would otherwise show as a failed check.
          checkCoverage: rawChecks.coverage,
          statusFailed,
          commitStatuses: rawChecks.statuses.map((status) => ({
            id: -status.id,
            name: status.context,
            status: status.state === 'pending' ? 'in_progress' : 'completed',
            conclusion: status.state === 'error' ? 'failure' : status.state,
            detailsUrl: status.target_url ?? null,
            appName: null,
          })),
          checks: checks.map((check) => ({
            id: check.id,
            name: check.name,
            status: check.status,
            conclusion: check.conclusion,
            detailsUrl: check.details_url ?? null,
            appName: check.app?.name ?? null,
          })),
          files: rawFiles.map((file) => ({
            filename: file.filename,
            status: file.status,
            additions: file.additions,
            deletions: file.deletions,
            changes: file.changes,
            patch: file.patch ?? null,
            previousFilename: file.previous_filename ?? null,
          })),
        })
      } catch (error) {
        if (hasStatus(error, 404))
          throw new AppError(
            404,
            'pull_not_found',
            'Pull request not found or not accessible to this installation',
          )
        if (hasStatus(error, 403))
          throw new AppError(
            403,
            'pull_forbidden',
            'Installation does not have pull request access to this repository',
          )
        if (error instanceof AppError) throw error
        handleGithubError(error, 'Failed to load pull request')
      }
    },
  )
}
