import { call } from './client'
import { cancelBindingOAuth, listBindings, startBindingOAuth } from './oauth-bindings'

import type { FigmaIntegration } from '../../shared/types/figma'
import type { BindingShare } from './binding-access'

export const listFigmaIntegrations = (teamId: string) =>
  listBindings<FigmaIntegration>(teamId, 'figma-integrations', 'integrations')

export const startFigmaOAuth = (teamId: string, share?: BindingShare) =>
  startBindingOAuth(teamId, 'figma-integrations', share)

export const cancelFigmaOAuth = (teamId: string, state: string) =>
  cancelBindingOAuth(teamId, 'figma-integrations', state)

export async function unbindFigmaIntegration(teamId: string, integrationId: string): Promise<void> {
  await call<void>('DELETE', `/teams/${teamId}/figma-integrations/${integrationId}`, undefined, {
    retry: false,
  })
}
