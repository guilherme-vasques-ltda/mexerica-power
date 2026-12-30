// Copyright Guilherme Vasques Ltda. See NOTICE.
import type { GithubPRDetail } from '../../types'

type Revision = { base: string; head: string }

export type ReviewSnapshot = {
  revision: Revision
  capturedAt: number
  author: string
  title: string
  description: string | null
  changedFiles: number
  files: string[]
  checks: GithubPRDetail['checks']
}

const FULL_SHA = /^[0-9a-f]{40}$/i
const REPOSITORY = /^[a-z\d][a-z\d-]*\/[a-z\d_.-]+$/i

function isSha(value: string | undefined): value is string {
  return value?.length === 40 && FULL_SHA.test(value)
}

function revisionOf(
  pull: Pick<GithubPRDetail, 'baseSha' | 'headSha'> | undefined,
): Revision | null {
  if (!pull || !isSha(pull.baseSha) || !isSha(pull.headSha)) return null

  return { base: pull.baseSha.toLowerCase(), head: pull.headSha.toLowerCase() }
}

export function reviewSnapshot(pull: GithubPRDetail, capturedAt: number): ReviewSnapshot | null {
  const revision = revisionOf(pull)

  if (!revision) return null

  return {
    revision,
    capturedAt,
    author: pull.author,
    title: pull.title,
    description: pull.body?.trim() || null,
    changedFiles: pull.changedFiles,
    files: pull.files.slice(0, 8).map(({ filename }) => filename),
    checks: pull.checks,
  }
}

export function reviewFreshness(
  snapshot: ReviewSnapshot,
  pull: Pick<GithubPRDetail, 'baseSha' | 'headSha'> | undefined,
) {
  const live = revisionOf(pull)

  if (!live) return { state: 'unknown' } as const
  if (snapshot.revision.base === live.base && snapshot.revision.head === live.head)
    return { state: 'current' } as const

  return { state: 'outdated', live } as const
}

export function reviewCompareUrls(repository: string, previous: Revision, live: Revision) {
  const name = repository.split('/')[1]

  if (
    repository !== repository.trim() ||
    !REPOSITORY.test(repository) ||
    name === '.' ||
    name === '..'
  )
    return []

  return (['head', 'base'] as const).flatMap((part) => {
    const from = previous[part]
    const to = live[part]

    if (from === to || !isSha(from) || !isSha(to)) return []

    // GitHub's two-dot compare uses the exact endpoints even when the branch was rewritten.
    return [{ part, url: `https://github.com/${repository}/compare/${from}..${to}` }]
  })
}
