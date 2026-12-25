import { withShare } from './binding-access'
import { call } from './client'

import type { BindingShare } from './binding-access'

export type OAuthStart = { authorizeUrl: string; state: string; expiresAt: string }

/** A team's bindings in one collection, such as `jira-sites`, listed under `key` in the response. */
export async function listBindings<T>(
  teamId: string,
  collection: string,
  key: string,
): Promise<T[]> {
  const data = await call<Partial<Record<string, T[]>> | T[]>(
    'GET',
    `/teams/${teamId}/${collection}`,
  )

  return Array.isArray(data) ? data : (data[key] ?? [])
}

export async function startBindingOAuth(
  teamId: string,
  collection: string,
  share?: BindingShare,
): Promise<OAuthStart> {
  return call<OAuthStart>(
    'POST',
    `/teams/${teamId}/${collection}/start-oauth`,
    withShare({}, share),
    { retry: false },
  )
}

export async function cancelBindingOAuth(
  teamId: string,
  collection: string,
  state: string,
): Promise<void> {
  await call<void>(
    'DELETE',
    `/teams/${teamId}/${collection}/start-oauth/${encodeURIComponent(state)}`,
    undefined,
    { retry: false },
  )
}

export async function unbindBinding(
  teamId: string,
  collection: string,
  bindingId: string,
): Promise<void> {
  await call<void>(
    'DELETE',
    `/teams/${teamId}/${collection}/${encodeURIComponent(bindingId)}`,
    undefined,
    { retry: false },
  )
}
