import { Hono } from 'hono'
import { createMiddleware } from 'hono/factory'

import { config } from '@/config'
import { AppError } from '@/lib/errors'
import { AI_CONSENT_VERSION, readAIConsent, shownConsentVersion } from '@/lib/identity/ai-consent'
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

/** Whether the person agreed to the AI data sharing notice their client shows, or the first one. */
export type VoiceConsent = (userId: string, sent: string | undefined) => Promise<boolean>

const savedConsent: VoiceConsent = async (userId, sent) =>
  (await readAIConsent(userId, shownConsentVersion(sent) ?? AI_CONSENT_VERSION)).accepted

/** Voice sends what people say and read to AI providers, so it needs the AI sharing consent
 * on every request, even from a client that does not send the notice it shows. */
const requireVoiceConsent = (consented: VoiceConsent) =>
  createMiddleware<{ Variables: AuthVariables }>(async (c, next) => {
    if (!(await consented(c.get('userId'), c.req.header('x-nuphos-ai-consent-version')))) {
      throw new AppError(
        403,
        'ai_consent_required',
        'Confirm your AI sharing choice before using voice',
      )
    }
    await next()
  })

export function createMexericaVoiceRoutes(
  settings: MexericaVoiceSettings = config.mexericaVoice,
  consented: VoiceConsent = savedConsent,
) {
  const app = new Hono<{ Variables: AuthVariables }>()

  app.use('*', async (c, next) => {
    c.header('Cache-Control', 'no-store')
    await next()
  })
  app.use('*', requireAuth, requireVoicePerson, requireVoiceConsent(consented))

  app.get('/capabilities', (c) => {
    const voice = voiceCapabilities(settings)

    return c.json(voice ? { voice } : {})
  })

  return app
}
