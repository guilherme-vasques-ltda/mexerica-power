import { call } from './client'
import { cancelBindingOAuth, listBindings, startBindingOAuth } from './oauth-bindings'

import type { SupabaseIntegration } from '../../shared/types/supabase'
import type { BindingShare } from './binding-access'

export const listSupabaseIntegrations = (teamId: string) =>
  listBindings<SupabaseIntegration>(teamId, 'supabase-integrations', 'integrations')

export const startSupabaseOAuth = (teamId: string, share?: BindingShare) =>
  startBindingOAuth(teamId, 'supabase-integrations', share)

export const cancelSupabaseOAuth = (teamId: string, state: string) =>
  cancelBindingOAuth(teamId, 'supabase-integrations', state)

export async function unbindSupabaseIntegration(
  teamId: string,
  integrationId: string,
): Promise<void> {
  await call<void>('DELETE', `/teams/${teamId}/supabase-integrations/${integrationId}`, undefined, {
    retry: false,
  })
}
