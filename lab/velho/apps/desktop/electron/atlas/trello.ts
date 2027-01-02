import { call } from './client'
import { cancelBindingOAuth, startBindingOAuth } from './oauth-bindings'

import type { BindingAccess } from '../../shared/types/k8s-core.ts'
import type { BindingShare } from '../../src/lib/bindingShare'

export type TrelloIntegration = {
  id: string
  label: string
  memberId: string
  username: string
  authorizedBy: string
  createdAt?: string
}

export async function listTrelloIntegrations(teamId: string): Promise<TrelloIntegration[]> {
  const data = await call<{ integrations: TrelloIntegration[] }>(
    'GET',
    `/teams/${teamId}/trello-integrations`,
  )

  return data.integrations ?? []
}

export function getTrelloAccess(teamId: string, id: string): Promise<BindingAccess> {
  return call<BindingAccess>('GET', `/teams/${teamId}/trello-integrations/${id}/access`)
}

export function updateTrelloAccess(
  teamId: string,
  id: string,
  input: Pick<BindingAccess, 'memberAllowList'>,
): Promise<BindingAccess> {
  return call<BindingAccess>('PUT', `/teams/${teamId}/trello-integrations/${id}/access`, input, {
    retry: false,
  })
}

export async function unbindTrelloIntegration(teamId: string, id: string): Promise<void> {
  await call<void>('DELETE', `/teams/${teamId}/trello-integrations/${id}`, undefined, {
    retry: false,
  })
}

export const startTrelloOAuth = (teamId: string, share?: BindingShare) =>
  startBindingOAuth(teamId, 'trello-integrations', share)

export const cancelTrelloOAuth = (teamId: string, state: string) =>
  cancelBindingOAuth(teamId, 'trello-integrations', state)
