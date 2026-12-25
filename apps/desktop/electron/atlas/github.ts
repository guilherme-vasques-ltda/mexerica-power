import { call } from './client'

import type { GithubPRDetail } from '../../shared/types/github-pr-detail.ts'
import type {
  GithubInstallation,
  GithubPR,
  GithubRepository,
  GithubWorkflowRun,
} from '../../shared/types/onprem-git.ts'
import type { BindingShare } from '../../src/lib/bindingShare'

export type { GithubInstallation } from '../../shared/types/onprem-git.ts'

export async function listGithubInstallations(teamId: string): Promise<GithubInstallation[]> {
  const data = await call<{ installations?: GithubInstallation[] } | GithubInstallation[]>(
    'GET',
    `/teams/${teamId}/github-installations`,
  )

  if (Array.isArray(data)) return data

  return data.installations ?? []
}

export async function getGithubInstallUrl(
  teamId: string,
  share?: BindingShare,
): Promise<{ url: string; appSlug: string }> {
  const query = share
    ? '?' +
      new URLSearchParams({
        shareMode: share.mode,
        shareMemberIds: share.memberIds.join(','),
      }).toString()
    : ''

  return call<{ url: string; appSlug: string }>(
    'GET',
    `/teams/${teamId}/github-installations/install-url${query}`,
  )
}

// bind / unbind are non-idempotent state changes; a transport error after the
// server already committed should surface to the user instead of silently
// retrying and producing 409s or duplicate-bind weirdness.
export async function bindGithubInstallation(
  teamId: string,
  installationId: number,
): Promise<GithubInstallation> {
  return call<GithubInstallation>(
    'POST',
    `/teams/${teamId}/github-installations`,
    { installationId },
    { retry: false },
  )
}

export async function unbindGithubInstallation(
  teamId: string,
  installationId: number,
): Promise<void> {
  await call<void>(
    'DELETE',
    `/teams/${teamId}/github-installations/${String(installationId)}`,
    undefined,
    {
      retry: false,
    },
  )
}

export async function listGithubRepositories(
  teamId: string,
  installationId: number,
): Promise<GithubRepository[]> {
  const data = await call<{ repositories: GithubRepository[] }>(
    'GET',
    `/teams/${teamId}/github-installations/${String(installationId)}/repositories`,
  )

  return data.repositories ?? []
}

export async function listGithubPulls(
  teamId: string,
  installationId: number,
  owner: string,
  repo: string,
  state: 'open' | 'closed' | 'all' = 'open',
): Promise<GithubPR[]> {
  const o = encodeURIComponent(owner)
  const r = encodeURIComponent(repo)
  const q = new URLSearchParams({ state }).toString()
  const data = await call<
    | GithubPR[]
    | {
        pulls?: GithubPR[]
        pullRequests?: GithubPR[]
        prs?: GithubPR[]
      }
  >(
    'GET',
    `/teams/${teamId}/github-installations/${String(installationId)}/repositories/${o}/${r}/pulls?${q}`,
  )

  if (Array.isArray(data)) return data

  return data.pulls ?? data.pullRequests ?? data.prs ?? []
}

export async function getGithubPull(
  teamId: string,
  installationId: number,
  owner: string,
  repo: string,
  pullNumber: number,
): Promise<GithubPRDetail> {
  const o = encodeURIComponent(owner)
  const r = encodeURIComponent(repo)

  return call<GithubPRDetail>(
    'GET',
    `/teams/${teamId}/github-installations/${String(installationId)}/repositories/${o}/${r}/pulls/${String(pullNumber)}`,
  )
}

export async function listGithubActionRuns(
  teamId: string,
  installationId: number,
  owner: string,
  repo: string,
  page = 1,
): Promise<{ runs: GithubWorkflowRun[]; totalCount: number }> {
  const o = encodeURIComponent(owner)
  const r = encodeURIComponent(repo)
  const q = new URLSearchParams({ page: String(page) }).toString()

  return call<{ runs: GithubWorkflowRun[]; totalCount: number }>(
    'GET',
    `/teams/${teamId}/github-installations/${String(installationId)}/repositories/${o}/${r}/actions/runs?${q}`,
  )
}
