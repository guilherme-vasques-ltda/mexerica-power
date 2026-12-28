import { beforeEach } from 'bun:test'

import { clearCanvaSessions } from '@/lib/byos/canva'

import { canvaAppRoutes } from './canva-app'
import { canvaIntegrationsRoutes } from './canva-integrations'
import { composioHarness } from './composio-app-testing'

import type { CanvaIntegrationBinding } from '@/models'

export { MEMBER, TEAM } from './composio-app-testing'

const harness = composioHarness<CanvaIntegrationBinding>(
  'canva',
  { app: canvaAppRoutes, integrations: canvaIntegrationsRoutes },
  (path, fails) => {
    if (path.endsWith('/tool_router/session')) return { session_id: 'trs_fixture' }
    if (!path.endsWith('/execute')) return undefined

    return fails
      ? { result_type: 'error', error: 'fixture-secret-marker', log_id: 'log_fixture' }
      : {
          result_type: 'completed',
          data: { data: { user_id: 'canva-user', display_name: 'Fixture' } },
        }
  },
)

export const { s, app, start } = harness

export function installCanvaHarness() {
  harness.install()
  beforeEach(clearCanvaSessions)
}
