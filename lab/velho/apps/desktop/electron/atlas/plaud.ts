import { call } from './client'
import { cancelBindingOAuth, startBindingOAuth, unbindBinding } from './oauth-bindings'

import type { BindingAccess } from '../../shared/types/k8s-core.ts'
import type { BindingShare } from '../../src/lib/bindingShare'

export type PlaudAccount = {
  id: string
  label: string
  userName: string | null
  userEmail: string | null
  createdAt?: string
}

export async function listPlaudAccounts(teamId: string): Promise<PlaudAccount[]> {
  const data = await call<{ accounts?: PlaudAccount[] }>('GET', `/teams/${teamId}/plaud-accounts`)

  return data.accounts ?? []
}

export const startPlaudOAuth = (teamId: string, share?: BindingShare) =>
  startBindingOAuth(teamId, 'plaud-accounts', share)

export const cancelPlaudOAuth = (teamId: string, state: string) =>
  cancelBindingOAuth(teamId, 'plaud-accounts', state)

export const unbindPlaud = (teamId: string, bindingId: string) =>
  unbindBinding(teamId, 'plaud-accounts', bindingId)

export async function getPlaudAccountAccess(
  teamId: string,
  bindingId: string,
): Promise<BindingAccess> {
  return call<BindingAccess>(
    'GET',
    `/teams/${teamId}/plaud-accounts/${encodeURIComponent(bindingId)}/access`,
  )
}

export async function updatePlaudAccountAccess(
  teamId: string,
  bindingId: string,
  access: Pick<BindingAccess, 'memberAllowList'>,
): Promise<BindingAccess> {
  return call<BindingAccess>(
    'PUT',
    `/teams/${teamId}/plaud-accounts/${encodeURIComponent(bindingId)}/access`,
    access,
    { retry: false },
  )
}
