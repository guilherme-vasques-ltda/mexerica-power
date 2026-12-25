import { composioHarness, toolProfile } from './composio-app-testing'
import { figmaAppRoutes } from './figma-app'
import { figmaIntegrationsRoutes } from './figma-integrations'

import type { FigmaIntegrationBinding } from '@/models'

export { MEMBER, TEAM } from './composio-app-testing'

export const {
  s,
  app,
  start,
  install: installFigmaHarness,
} = composioHarness<FigmaIntegrationBinding>(
  'figma',
  { app: figmaAppRoutes, integrations: figmaIntegrationsRoutes },
  toolProfile({ id: 'figma-user', handle: 'Fixture', email: null }),
)
