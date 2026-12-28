import type { SupabaseBindResult, SupabaseIntegration } from '../../shared/types/supabase.ts'
import type { BindingShare } from '../lib/bindingShare.ts'

export type WindowSupabaseApi = {
  atlasListSupabaseIntegrations(teamId: string): Promise<SupabaseIntegration[]>
  atlasStartSupabaseOAuth(teamId: string, share?: BindingShare): Promise<SupabaseBindResult>
  atlasCancelSupabaseOAuth(teamId: string): Promise<void>
  atlasUnbindSupabaseIntegration(teamId: string, integrationId: string): Promise<void>
}
