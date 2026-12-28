// Modified by Guilherme Vasques Ltda for Mexerica. See NOTICE.
import { call } from './client.ts'

import type {
  PersonalCredential,
  PersonalCredentialProvider,
  TeamGoogleClient,
} from '../../src/types/team'

// The signed-in member's own GitHub / Linear grants — user-scoped, not team-scoped.
export async function listPersonalCredentials(): Promise<PersonalCredential[]> {
  const res = await call<{ credentials: PersonalCredential[] }>(
    'GET',
    '/personal-credentials?accountKeys=1',
  )

  return res.credentials
}

// Gmail / Google Drive connect through a team's own Google OAuth client.
export function startPersonalCredential(
  provider: PersonalCredentialProvider,
  teamId?: string,
): Promise<{ authorizeUrl: string; state: string }> {
  return call('POST', `/personal-credentials/${provider}/start`, teamId ? { teamId } : undefined, {
    retry: false,
  })
}

/** The team's own client, and whether members can connect through Composio without one. */
export async function getTeamGoogleClient(teamId: string): Promise<TeamGoogleClient> {
  const res = await call<Omit<TeamGoogleClient, 'composio'> & { composio?: boolean }>(
    'GET',
    `/teams/${teamId}/google-oauth-client`,
  )

  return {
    clientId: res.clientId,
    composio: res.composio ?? false,
    directOAuth: res.directOAuth === true,
  }
}

export async function setTeamGoogleClient(
  teamId: string,
  clientId: string,
  clientSecret: string,
): Promise<void> {
  await call(
    'PUT',
    `/teams/${teamId}/google-oauth-client`,
    { clientId, clientSecret },
    {
      retry: false,
    },
  )
}

export async function deleteTeamGoogleClient(teamId: string): Promise<void> {
  await call('DELETE', `/teams/${teamId}/google-oauth-client`, undefined, { retry: false })
}

export async function deletePersonalCredential(
  provider: PersonalCredentialProvider,
  teamId?: string,
  connectionId?: string,
): Promise<{ revoked: boolean }> {
  const params = new URLSearchParams()

  if (teamId) params.set('teamId', teamId)
  if (connectionId) params.set('connectionId', connectionId)
  const query = params.size ? `?${params.toString()}` : ''

  const answer = await call<{ revoked?: boolean } | undefined>(
    'DELETE',
    `/personal-credentials/${provider}${query}`,
    undefined,
    { retry: false },
  )

  return { revoked: answer?.revoked !== false }
}

export function completePersonalCredential(
  provider: PersonalCredentialProvider,
  state: string,
  code: string,
): Promise<PersonalCredential> {
  return call(
    'POST',
    `/personal-credentials/${provider}/complete`,
    { state, code },
    { retry: false },
  )
}
