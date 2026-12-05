// Routes for per-bot storage (MEP-180), announced on /agent/mexerica-storage/capabilities. An app
// asks before showing anything; a server without them answers 404 and the app shows nothing new.
import { Hono } from 'hono'

import { config } from '@/config'

import type { MexericaBotStorageSettings } from '@/config/mexerica-bot-storage'
import type { AuthVariables } from '@/middleware/auth'

/** What this server supports, each key present only when on: an old app reads none of them. */
export function botStorageCapabilities(settings: Pick<MexericaBotStorageSettings, 'enabled'>) {
  return settings.enabled ? { botStorage: true } : {}
}

export function createBotStorageRoutes(
  settings: () => MexericaBotStorageSettings = () => config.mexericaBotStorage,
) {
  const app = new Hono<{ Variables: AuthVariables }>()

  app.get('/mexerica-storage/capabilities', (c) => c.json(botStorageCapabilities(settings())))

  return app
}
