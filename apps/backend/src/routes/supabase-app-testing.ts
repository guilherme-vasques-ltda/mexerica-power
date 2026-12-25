// Modified by Guilherme Vasques Ltda for Mexerica. See NOTICE.
import { composioHarness, toolProfile } from './composio-app-testing'
import { supabaseAppRoutes } from './supabase-app'
import { supabaseIntegrationsRoutes } from './supabase-integrations'

import type { SupabaseIntegrationBinding } from '@/models'

export { MEMBER, TEAM } from './composio-app-testing'

export const {
  s,
  app,
  start,
  install: installSupabaseHarness,
} = composioHarness<SupabaseIntegrationBinding>(
  'supabase',
  { app: supabaseAppRoutes, integrations: supabaseIntegrationsRoutes },
  toolProfile({ details: [{ id: 'supabase-org', name: 'Fixture', slug: 'fixture' }] }),
)
