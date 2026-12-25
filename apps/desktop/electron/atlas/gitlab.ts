import { withShare } from './binding-access'
import { call } from './client'

import type {
  GitlabBinding,
  GitlabBindingNamespaces,
  GitlabMergeRequest,
  GitlabPipeline,
  GitlabProject,
} from '../../shared/types/onprem-git.ts'
import type { BindingShare } from '../../src/lib/bindingShare'

export type GitlabOAuthStart = {
  authorizeUrl: string
  state: string
  hostUrl: string
  expiresAt: string
}

export async function listGitlabBindings(teamId: string): Promise<GitlabBinding[]> {
  const data = await call<{ bindings?: GitlabBinding[] } | GitlabBinding[]>(
    'GET',
    `/teams/${teamId}/gitlab-bindings`,
  )

  if (Array.isArray(data)) return data

  return data.bindings ?? []
}

export async function startGitlabOAuth(
  teamId: string,
  hostUrl: string,
  clientId?: string,
  clientSecret?: string,
  scopes?: string[],
  share?: BindingShare,
): Promise<GitlabOAuthStart> {
  return call<GitlabOAuthStart>(
    'POST',
    `/teams/${teamId}/gitlab-bindings/start-oauth`,
    withShare(
      { hostUrl, clientId, clientSecret, ...(scopes && scopes.length > 0 ? { scopes } : {}) },
      share,
    ),
    { retry: false },
  )
}

export async function cancelGitlabOAuth(teamId: string, state: string): Promise<void> {
  await call<void>(
    'DELETE',
    `/teams/${teamId}/gitlab-bindings/start-oauth/${encodeURIComponent(state)}`,
    undefined,
    { retry: false },
  )
}

export async function unbindGitlab(teamId: string, bindingId: string): Promise<void> {
  await call<void>(
    'DELETE',
    `/teams/${teamId}/gitlab-bindings/${encodeURIComponent(bindingId)}`,
    undefined,
    { retry: false },
  )
}

export async function listGitlabNamespaces(teamId: string): Promise<GitlabBindingNamespaces[]> {
  const data = await call<{ bindings: GitlabBindingNamespaces[] }>(
    'GET',
    `/teams/${teamId}/gitlab-bindings/namespaces`,
  )

  return data.bindings ?? []
}

export async function listGitlabProjects(
  teamId: string,
  bindingId: string,
  namespaceFullPath?: string,
): Promise<GitlabProject[]> {
  const q = namespaceFullPath
    ? `?${String(new URLSearchParams({ namespace: namespaceFullPath }))}`
    : ''
  const data = await call<{ projects: GitlabProject[] }>(
    'GET',
    `/teams/${teamId}/gitlab-bindings/${encodeURIComponent(bindingId)}/projects${q}`,
  )

  return data.projects ?? []
}

export async function listGitlabMergeRequests(
  teamId: string,
  bindingId: string,
  projectId: number,
  state: 'opened' | 'closed' | 'merged' | 'all' = 'opened',
): Promise<GitlabMergeRequest[]> {
  const q = new URLSearchParams({ state }).toString()
  const data = await call<{ mergeRequests: GitlabMergeRequest[] }>(
    'GET',
    `/teams/${teamId}/gitlab-bindings/${encodeURIComponent(bindingId)}/projects/${String(projectId)}/merge-requests?${q}`,
  )

  return data.mergeRequests ?? []
}

export async function listGitlabPipelines(
  teamId: string,
  bindingId: string,
  projectId: number,
  page = 1,
): Promise<GitlabPipeline[]> {
  const q = new URLSearchParams({ page: String(page) }).toString()
  const data = await call<{ pipelines: GitlabPipeline[] }>(
    'GET',
    `/teams/${teamId}/gitlab-bindings/${encodeURIComponent(bindingId)}/projects/${String(projectId)}/pipelines?${q}`,
  )

  return data.pipelines ?? []
}
