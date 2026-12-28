import { call } from './client'
import { cancelBindingOAuth, listBindings, startBindingOAuth } from './oauth-bindings'

import type { VercelIntegration } from '../../shared/types/vercel'
import type { BindingShare } from './binding-access'

export const listVercelIntegrations = (teamId: string) =>
  listBindings<VercelIntegration>(teamId, 'vercel-integrations', 'integrations')

export const startVercelOAuth = (teamId: string, share?: BindingShare) =>
  startBindingOAuth(teamId, 'vercel-integrations', share)

export const cancelVercelOAuth = (teamId: string, state: string) =>
  cancelBindingOAuth(teamId, 'vercel-integrations', state)

export async function unbindVercelIntegration(
  teamId: string,
  integrationId: string,
): Promise<void> {
  await call<void>('DELETE', `/teams/${teamId}/vercel-integrations/${integrationId}`, undefined, {
    retry: false,
  })
}
