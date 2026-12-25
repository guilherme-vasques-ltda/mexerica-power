import { call } from './client'

import type { BindingAccess } from '../../shared/types/k8s-core.ts'
import type {
  PosthogIntegration,
  PosthogOAuthInput,
  PosthogProject,
  PosthogScopeCatalog,
} from '../../src/types/posthog.ts'
import type { OAuthStart } from './oauth-bindings'

export type { PosthogOAuthInput } from '../../src/types/posthog.ts'

const base = (teamId: string) => `/teams/${teamId}/posthog-integrations`

export async function listPosthogIntegrations(teamId: string): Promise<PosthogIntegration[]> {
  const data = await call<{ integrations: PosthogIntegration[] }>('GET', base(teamId))

  return data.integrations
}

export async function getPosthogScopeCatalog(teamId: string): Promise<PosthogScopeCatalog> {
  return call<PosthogScopeCatalog>('GET', `${base(teamId)}/scope-catalog`)
}

export async function startPosthogOAuth(
  teamId: string,
  input: PosthogOAuthInput,
): Promise<OAuthStart> {
  return call<OAuthStart>('POST', `${base(teamId)}/start-oauth`, input, { retry: false })
}

export async function cancelPosthogOAuth(teamId: string, state: string): Promise<void> {
  await call<unknown>(
    'DELETE',
    `${base(teamId)}/start-oauth/${encodeURIComponent(state)}`,
    undefined,
    { retry: false },
  )
}

export async function unbindPosthogIntegration(
  teamId: string,
  integrationId: string,
): Promise<void> {
  await call<unknown>('DELETE', `${base(teamId)}/${integrationId}`, undefined, { retry: false })
}

export async function listPosthogAvailableProjects(
  teamId: string,
  integrationId: string,
): Promise<PosthogProject[]> {
  const data = await call<{ projects: PosthogProject[] }>(
    'GET',
    `${base(teamId)}/${integrationId}/available-projects`,
  )

  return data.projects
}

export async function updatePosthogProjects(
  teamId: string,
  integrationId: string,
  projectIds: number[],
): Promise<PosthogIntegration> {
  return call<PosthogIntegration>(
    'PUT',
    `${base(teamId)}/${integrationId}/projects`,
    { projectIds },
    { retry: false },
  )
}

export async function getPosthogIntegrationAccess(
  teamId: string,
  integrationId: string,
): Promise<BindingAccess> {
  return call<BindingAccess>('GET', `${base(teamId)}/${integrationId}/access`)
}

export async function updatePosthogIntegrationAccess(
  teamId: string,
  integrationId: string,
  access: Pick<BindingAccess, 'memberAllowList'>,
): Promise<BindingAccess> {
  return call<BindingAccess>('PUT', `${base(teamId)}/${integrationId}/access`, access)
}
