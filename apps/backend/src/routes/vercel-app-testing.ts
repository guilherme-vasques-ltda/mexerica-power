import { composioHarness, toolProfile } from './composio-app-testing'
import { vercelAppRoutes } from './vercel-app'
import { vercelIntegrationsRoutes } from './vercel-integrations'

import type { VercelIntegrationBinding } from '@/models'

export { MEMBER, TEAM } from './composio-app-testing'

export const {
  s,
  app,
  start,
  install: installVercelHarness,
} = composioHarness<VercelIntegrationBinding>(
  'vercel',
  { app: vercelAppRoutes, integrations: vercelIntegrationsRoutes },
  toolProfile({ user: { id: 'vercel-user', username: 'Fixture', email: null } }),
)
