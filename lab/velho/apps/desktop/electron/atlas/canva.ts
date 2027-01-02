import { call } from './client'
import { cancelBindingOAuth, listBindings, startBindingOAuth } from './oauth-bindings'

import type { CanvaIntegration } from '../../shared/types/canva'
import type { BindingShare } from './binding-access'

export const listCanvaIntegrations = (teamId: string) =>
  listBindings<CanvaIntegration>(teamId, 'canva-integrations', 'integrations')

export const startCanvaOAuth = (teamId: string, share?: BindingShare) =>
  startBindingOAuth(teamId, 'canva-integrations', share)

export const cancelCanvaOAuth = (teamId: string, state: string) =>
  cancelBindingOAuth(teamId, 'canva-integrations', state)

export async function unbindCanvaIntegration(teamId: string, integrationId: string): Promise<void> {
  await call<void>('DELETE', `/teams/${teamId}/canva-integrations/${integrationId}`, undefined, {
    retry: false,
  })
}
