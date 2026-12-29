import type { GithubPullBlocker } from '../../shared/types/github-pr-detail.ts'

export type SessionResource = {
  id: string
  /** Slack and Discord entries are the session's chat thread; unlinking unbinds it. */
  provider: 'github' | 'gitlab' | 'linear' | 'slack' | 'discord'
  title: string
  url: string
  state: string
  /** Linear workflow state type, e.g. `started` or `completed`. */
  stateType?: string
  repository?: string
  number?: number
  /** What blocks an open PR: failing checks, requested changes or a conflict. Shown as a mark beside the tag. */
  health?: GithubPullBlocker | null
  /** The reasons confirmed by the server for this version, in display order. */
  pullReview?: { sha: string; blockers: GithubPullBlocker[]; checksSettled?: boolean } | null
  /** An open PR or merge request still marked as a draft. */
  draft?: boolean
  /** A GitHub issue rather than a pull request; absent for pull requests. */
  kind?: 'issue'
  /** A linked GitHub PR's review watch; absent on servers without one. */
  watch?: PrWatch
  linkedAt: string
  /** When a linked pull request was merged; absent on servers that do not keep it. */
  mergedAt?: string
}

/** Follows a linked PR's checks and review until green; see `mexerica/pr-watch`. */
export type PrWatch = {
  enabled: boolean
  status: 'watching' | 'fixing' | 'green' | 'paused'
  attempts: number
  /** When the watch last changed, such as when the checks were last read. */
  updatedAt?: string
}

/** A GitHub pull request or a GitLab merge request: both show as pull-request tags. */
export function isPull(resource: Pick<SessionResource, 'provider'>) {
  return resource.provider === 'github' || resource.provider === 'gitlab'
}

/** A linked GitHub issue's state, open or closed; null for anything else. */
export function githubIssueState(
  resource: Pick<SessionResource, 'provider' | 'kind' | 'state'>,
): 'open' | 'closed' | null {
  if (resource.provider !== 'github' || resource.kind !== 'issue') return null

  return resource.state === 'closed' ? 'closed' : 'open'
}

export type SessionResourcesResponse = { resources: SessionResource[]; canManage: boolean }
