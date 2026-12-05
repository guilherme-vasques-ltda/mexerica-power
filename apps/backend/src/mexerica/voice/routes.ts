import { Hono } from 'hono'
import { createMiddleware } from 'hono/factory'

import { config } from '@/config'
import { AppError } from '@/lib/errors'
import { requireAuth } from '@/middleware/auth/core'

import { voiceCapabilities } from './capabilities'

import type { MexericaVoiceSettings } from '@/config/mexerica-voice'
import type { AuthVariables } from '@/middleware/auth'

/** Only a person signed in to an app; a CLI token, a Bot or a task's run token cannot. */
export const requireVoicePerson = createMiddleware<{ Variables: AuthVariables }>(
  async (c, next) => {
    if (!c.get('sessionId') || c.get('cliToken') || c.get('agentRun')) {
      throw new AppError(403, 'session_required', 'Open the app to use voice')
    }
    await next()
  },
)

export function createMexericaVoiceRoutes(settings: MexericaVoiceSettings = config.mexericaVoice) {
  const app = new Hono<{ Variables: AuthVariables }>()

  app.use('*', async (c, next) => {
    c.header('Cache-Control', 'no-store')
    await next()
  })
  app.use('*', requireAuth, requireVoicePerson)

  app.get('/capabilities', (c) => {
    const voice = voiceCapabilities(settings)

    return c.json(voice ? { voice } : {})
  })

  return app
}
